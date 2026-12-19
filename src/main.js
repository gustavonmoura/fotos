import './style.css';
import { supabase } from './supabaseClient.js';
import { POEMAS_E_FRASES, BOM_DIA_SUGESTOES } from './conteudoRomantico.js';

const SESSION_KEY = 'nosso_album_session_token';
const FAV_POEMAS_KEY = 'nosso_album_fav_poemas';

const state = {
  token: localStorage.getItem(SESSION_KEY) || null,
  usuario: null,
  fotos: [],
  poemasCustom: [],
  favPoemas: new Set(JSON.parse(localStorage.getItem(FAV_POEMAS_KEY) || '[]')),
  albumFiltro: 'Todos',
  buscaFoto: '',
  poemaPara: 'todos',
  poemaTipo: 'todos',
  bomDiaEstilo: 'Todos',
  bomDiaPara: 'todos',
  bomDiaAtual: BOM_DIA_SUGESTOES[Math.floor(Math.random() * BOM_DIA_SUGESTOES.length)],
  modalFotoId: null
};

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const todayIso = () => new Date().toISOString().slice(0, 10);

const formatDate = (isoDate) => {
  if (!isoDate) return '—';
  const [y, m, d] = String(isoDate).split('-');
  return y && m && d ? `${d}/${m}/${y}` : isoDate;
};

const labelDestinatario = (key) => {
  if (key === 'ela') return 'Para Ela';
  if (key === 'ele') return 'Para Ele';
  if (key === 'nos') return 'Para Nós Dois';
  return 'Para Ambos';
};

function showBanner(message, type = 'success') {
  const banner = document.getElementById('status-banner');
  banner.textContent = message;
  banner.className = `banner ${type}`;
}

function hideBanner() {
  document.getElementById('status-banner').className = 'banner hidden';
}

async function copyText(text, btnEl) {
  try {
    await navigator.clipboard.writeText(text);
    if (btnEl) {
      const original = btnEl.textContent;
      btnEl.textContent = '✓ Copiado!';
      setTimeout(() => {
        btnEl.textContent = original;
      }, 1600);
    } else {
      showBanner('Texto copiado!', 'success');
    }
  } catch {
    showBanner('Não foi possível copiar automaticamente. Selecione e copie o texto.', 'error');
  }
}

function startDateKey() {
  return state.usuario ? `nosso_album_start_${state.usuario.id}` : 'nosso_album_start';
}

function renderStats() {
  document.getElementById('stat-fotos').textContent = state.fotos.length;
  document.getElementById('stat-favoritas').textContent = state.fotos.filter((f) => f.favorita).length;
  const totalPoemas = POEMAS_E_FRASES.length + state.poemasCustom.length;
  document.getElementById('stat-poemas').textContent = totalPoemas;
  document.getElementById('stat-poemas-meta').textContent = `${state.poemasCustom.length} escrito(s) por vocês`;

  const savedDate = localStorage.getItem(startDateKey());
  const diasEl = document.getElementById('stat-dias');
  if (!savedDate) {
    diasEl.textContent = '—';
  } else {
    const start = new Date(`${savedDate}T00:00:00`);
    const now = new Date();
    const diffDays = Math.max(0, Math.floor((now - start) / (1000 * 60 * 60 * 24)));
    diasEl.textContent = `${diffDays}`;
  }
}

// ---------- Compressão leve de imagem antes do upload ----------
function compressImage(file, maxSide = 1600, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxSide || height > maxSide) {
        if (width >= height) {
          height = Math.round((height * maxSide) / width);
          width = maxSide;
        } else {
          width = Math.round((width * maxSide) / height);
          height = maxSide;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) reject(new Error('Falha ao preparar a imagem.'));
          else resolve(blob);
        },
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Arquivo de imagem inválido.'));
    };
    img.src = objectUrl;
  });
}

// ---------- Galeria ----------
function renderGaleria() {
  const grid = document.getElementById('galeria-grid');
  const busca = state.buscaFoto.trim().toLowerCase();

  const filtered = state.fotos.filter((f) => {
    if (state.albumFiltro === 'Favoritas' && !f.favorita) return false;
    if (state.albumFiltro !== 'Todos' && state.albumFiltro !== 'Favoritas' && f.album !== state.albumFiltro) {
      return false;
    }
    if (busca) {
      const hay = `${f.titulo || ''} ${f.legenda || ''} ${f.album || ''}`.toLowerCase();
      if (!hay.includes(busca)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    grid.innerHTML =
      '<p class="empty-state">Nenhuma foto encontrada ainda. Adicione a primeira recordação ao lado! 📸</p>';
    return;
  }

  grid.innerHTML = filtered
    .map(
      (f) => `
      <article class="polaroid-card" data-open-foto="${f.id}">
        <div class="polaroid-img-wrap">
          <img src="${escapeHtml(f.imagem_url)}" alt="${escapeHtml(f.titulo)}" loading="lazy" />
          <button
            type="button"
            class="polaroid-fav ${f.favorita ? 'active' : ''}"
            data-toggle-fav="${f.id}"
            title="${f.favorita ? 'Remover dos favoritos' : 'Favoritar recordação'}"
          >
            ${f.favorita ? '❤' : '♡'}
          </button>
        </div>
        <div class="polaroid-title">${escapeHtml(f.titulo)}</div>
        <div class="polaroid-meta">
          <span>${escapeHtml(f.album)}</span>
          <span>${escapeHtml(formatDate(f.data_momento))}</span>
        </div>
        ${f.legenda ? `<p class="polaroid-caption">${escapeHtml(f.legenda)}</p>` : ''}
      </article>
    `
    )
    .join('');
}

function openPhotoModal(fotoId) {
  const foto = state.fotos.find((f) => Number(f.id) === Number(fotoId));
  if (!foto) return;
  state.modalFotoId = foto.id;

  document.getElementById('modal-photo-img').src = foto.imagem_url;
  document.getElementById('modal-photo-img').alt = foto.titulo;
  document.getElementById('modal-photo-title').textContent = foto.titulo;
  document.getElementById('modal-photo-meta').textContent = `${foto.album} • ${formatDate(foto.data_momento)}`;
  document.getElementById('modal-photo-legenda').textContent = foto.legenda || 'Sem legenda.';
  document.getElementById('btn-modal-fav').textContent = foto.favorita ? '❤ Favorita' : '♡ Favoritar';

  document.getElementById('photo-modal').classList.remove('hidden');
}

function closePhotoModal() {
  state.modalFotoId = null;
  document.getElementById('photo-modal').classList.add('hidden');
}

async function toggleFavoritaFoto(fotoId) {
  const foto = state.fotos.find((f) => Number(f.id) === Number(fotoId));
  if (!foto) return;
  const nextVal = !foto.favorita;
  const { error } = await supabase.rpc('favoritar_foto', {
    p_token: state.token,
    p_foto_id: foto.id,
    p_favorita: nextVal
  });
  if (error) {
    showBanner(`Erro ao favoritar foto: ${error.message}`, 'error');
    return;
  }
  foto.favorita = nextVal;
  renderStats();
  renderGaleria();
  if (Number(state.modalFotoId) === Number(foto.id)) {
    document.getElementById('btn-modal-fav').textContent = nextVal ? '❤ Favorita' : '♡ Favoritar';
  }
}

async function deleteFoto(fotoId) {
  const confirmed = window.confirm('Deseja realmente excluir esta recordação da galeria?');
  if (!confirmed) return;

  const { data: storagePath, error } = await supabase.rpc('excluir_foto', {
    p_token: state.token,
    p_foto_id: Number(fotoId)
  });

  if (error) {
    showBanner(`Erro ao excluir foto: ${error.message}`, 'error');
    return;
  }

  if (storagePath) {
    await supabase.storage.from('fotos-casal').remove([storagePath]);
  }

  state.fotos = state.fotos.filter((f) => Number(f.id) !== Number(fotoId));
  closePhotoModal();
  renderStats();
  renderGaleria();
  showBanner('Foto removida da galeria.', 'success');
}

// ---------- Poemas & Frases ----------
function getAllPoemas() {
  const custom = state.poemasCustom.map((p) => ({
    id: `custom-${p.id}`,
    dbId: p.id,
    tipo: p.tipo,
    paraQuem: p.para_quem,
    titulo: p.titulo || null,
    texto: p.texto,
    isCustom: true
  }));
  return [...custom, ...POEMAS_E_FRASES];
}

function renderPoemas() {
  const all = getAllPoemas();
  const filtered = all.filter((item) => {
    if (state.poemaPara !== 'todos' && item.paraQuem !== state.poemaPara) return false;
    if (state.poemaTipo === 'poema' && item.tipo !== 'poema') return false;
    if (state.poemaTipo === 'frase' && item.tipo !== 'frase') return false;
    if (state.poemaTipo === 'favoritos' && !state.favPoemas.has(item.id)) return false;
    if (state.poemaTipo === 'nossos' && !item.isCustom) return false;
    return true;
  });

  const grid = document.getElementById('poemas-grid');
  if (!filtered.length) {
    grid.innerHTML = '<p class="empty-state">Nenhum poema ou frase encontrado para este filtro.</p>';
    return;
  }

  grid.innerHTML = filtered
    .map((p) => {
      const isFav = state.favPoemas.has(p.id);
      const waText = encodeURIComponent(p.titulo ? `${p.titulo}\n\n${p.texto}` : p.texto);
      return `
        <article class="poema-card">
          <div class="poema-header">
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <span class="badge">${p.tipo === 'poema' ? 'Poema' : 'Frase'}</span>
              <span class="badge badge-soft">${escapeHtml(labelDestinatario(p.paraQuem))}</span>
              ${p.isCustom ? '<span class="badge">Nosso</span>' : ''}
            </div>
            <button type="button" class="link-btn" data-fav-poema="${escapeHtml(p.id)}" aria-label="Favoritar">
              ${isFav ? '❤ Favorito' : '♡ Favoritar'}
            </button>
          </div>
          ${p.titulo ? `<h3 class="poema-titulo">${escapeHtml(p.titulo)}</h3>` : ''}
          <p class="poema-texto">${escapeHtml(p.texto)}</p>
          <div class="card-actions">
            <button type="button" class="btn-secondary" data-copy-text="${escapeHtml(p.texto)}">📋 Copiar</button>
            <a class="btn-outline" href="https://wa.me/?text=${waText}" target="_blank" rel="noopener noreferrer">💬 WhatsApp</a>
            ${
              p.isCustom
                ? `<button type="button" class="btn-danger-outline" data-delete-poema="${p.dbId}">Excluir</button>`
                : ''
            }
          </div>
        </article>
      `;
    })
    .join('');
}

// ---------- Bom Dia ----------
function getFilteredBomDia() {
  return BOM_DIA_SUGESTOES.filter((b) => {
    if (state.bomDiaEstilo !== 'Todos' && b.estilo !== state.bomDiaEstilo) return false;
    if (state.bomDiaPara !== 'todos' && b.paraQuem !== state.bomDiaPara) return false;
    return true;
  });
}

function renderBomDiaHero() {
  const item = state.bomDiaAtual || BOM_DIA_SUGESTOES[0];
  document.getElementById('bom-dia-destaque').textContent = `“${item.texto}”`;
  document.getElementById('bom-dia-destaque-estilo').textContent = item.estilo;
  document.getElementById('bom-dia-destaque-para').textContent = labelDestinatario(item.paraQuem);
  document.getElementById('btn-whats-bom-dia').href = `https://wa.me/?text=${encodeURIComponent(item.texto)}`;
}

function renderBomDiaGrid() {
  const items = getFilteredBomDia();
  const grid = document.getElementById('bom-dia-grid');
  if (!items.length) {
    grid.innerHTML = '<p class="empty-state">Nenhuma mensagem encontrada para essa combinação de filtros.</p>';
    return;
  }

  grid.innerHTML = items
    .map(
      (b) => `
      <article class="poema-card">
        <div class="poema-header">
          <span class="badge">${escapeHtml(b.estilo)}</span>
          <span class="badge badge-soft">${escapeHtml(labelDestinatario(b.paraQuem))}</span>
        </div>
        <p class="poema-texto">“${escapeHtml(b.texto)}”</p>
        <div class="card-actions">
          <button type="button" class="btn-secondary" data-copy-text="${escapeHtml(b.texto)}">📋 Copiar</button>
          <a class="btn-outline" href="https://wa.me/?text=${encodeURIComponent(b.texto)}" target="_blank" rel="noopener noreferrer">💬 WhatsApp</a>
        </div>
      </article>
    `
    )
    .join('');
}

// ---------- Dados do Supabase ----------
async function loadData() {
  if (!state.token) return;
  const [fotosRes, poemasRes] = await Promise.all([
    supabase.rpc('listar_fotos', { p_token: state.token }),
    supabase.rpc('listar_poemas', { p_token: state.token })
  ]);

  if (fotosRes.error) {
    showBanner(`Erro ao carregar fotos: ${fotosRes.error.message}`, 'error');
    return;
  }
  if (poemasRes.error) {
    showBanner(`Erro ao carregar poemas: ${poemasRes.error.message}`, 'error');
    return;
  }

  state.fotos = fotosRes.data || [];
  state.poemasCustom = poemasRes.data || [];
  renderStats();
  renderGaleria();
  renderPoemas();
}

function updateUIForAuth() {
  const logged = Boolean(state.usuario && state.token);
  document.getElementById('auth-screen').classList.toggle('hidden', logged);
  document.getElementById('app-content').classList.toggle('hidden', !logged);
  document.getElementById('topbar-actions').classList.toggle('hidden', !logged);

  if (logged) {
    document.getElementById('user-pill').textContent = `${state.usuario.nome_exibicao} (@${state.usuario.username})`;
    renderBomDiaHero();
    renderBomDiaGrid();
    renderPoemas();
    loadData();
  }
}

async function restoreSession() {
  if (!state.token) {
    updateUIForAuth();
    return;
  }

  const { data, error } = await supabase.rpc('validar_sessao', { p_token: state.token });
  if (error || !data?.usuario) {
    state.token = null;
    state.usuario = null;
    localStorage.removeItem(SESSION_KEY);
    updateUIForAuth();
    return;
  }

  state.usuario = data.usuario;
  updateUIForAuth();
}

// ---------- Setup de Eventos ----------
function setupTabs() {
  const buttons = document.querySelectorAll('.tabs .tab-btn');
  const panels = document.querySelectorAll('.tab-panel');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      buttons.forEach((b) => b.classList.toggle('active', b === btn));
      panels.forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));
    });
  });
}

function setupAuth() {
  const tabLogin = document.getElementById('auth-tab-login');
  const tabSignup = document.getElementById('auth-tab-signup');
  const formLogin = document.getElementById('form-login');
  const formSignup = document.getElementById('form-signup');

  tabLogin.addEventListener('click', () => {
    tabLogin.classList.add('active');
    tabSignup.classList.remove('active');
    formLogin.classList.remove('hidden');
    formSignup.classList.add('hidden');
    hideBanner();
  });

  tabSignup.addEventListener('click', () => {
    tabSignup.classList.add('active');
    tabLogin.classList.remove('active');
    formSignup.classList.remove('hidden');
    formLogin.classList.add('hidden');
    hideBanner();
  });

  // Mantém apenas dígitos no campo de PIN
  ['login-pin', 'signup-pin'].forEach((id) => {
    document.getElementById(id).addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4);
    });
  });

  formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideBanner();
    const btn = formLogin.querySelector('button[type="submit"]');
    btn.disabled = true;

    const username = document.getElementById('login-username').value.trim().toLowerCase();
    const pin = document.getElementById('login-pin').value.trim();

    const { data, error } = await supabase.rpc('entrar_usuario', {
      p_username: username,
      p_pin: pin
    });
    btn.disabled = false;

    if (error || !data?.token) {
      showBanner(error?.message || 'Não foi possível entrar.', 'error');
      return;
    }

    state.token = data.token;
    state.usuario = data.usuario;
    localStorage.setItem(SESSION_KEY, data.token);
    formLogin.reset();
    showBanner(`Bem-vindo(a), ${data.usuario.nome_exibicao}! ❤`, 'success');
    updateUIForAuth();
  });

  formSignup.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideBanner();
    const btn = formSignup.querySelector('button[type="submit"]');
    btn.disabled = true;

    const nome = document.getElementById('signup-nome').value.trim();
    const username = document.getElementById('signup-username').value.trim().toLowerCase();
    const pin = document.getElementById('signup-pin').value.trim();

    const { data, error } = await supabase.rpc('cadastrar_usuario', {
      p_username: username,
      p_nome: nome,
      p_pin: pin
    });
    btn.disabled = false;

    if (error || !data?.token) {
      showBanner(error?.message || 'Não foi possível criar o acesso.', 'error');
      return;
    }

    state.token = data.token;
    state.usuario = data.usuario;
    localStorage.setItem(SESSION_KEY, data.token);
    formSignup.reset();
    showBanner('Espaço do casal criado com sucesso! Bem-vindos ❤', 'success');
    updateUIForAuth();
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    if (state.token) {
      await supabase.rpc('sair_sessao', { p_token: state.token });
    }
    state.token = null;
    state.usuario = null;
    state.fotos = [];
    state.poemasCustom = [];
    localStorage.removeItem(SESSION_KEY);
    hideBanner();
    updateUIForAuth();
  });
}

function setupActions() {
  document.getElementById('foto-data').value = todayIso();

  // Prévia da imagem selecionada
  const fileInput = document.getElementById('foto-arquivo');
  const previewImg = document.getElementById('foto-preview');
  const dropText = document.getElementById('file-dropzone-text');

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) {
      previewImg.classList.add('hidden');
      dropText.textContent = 'Clique para escolher uma foto';
      return;
    }
    previewImg.src = URL.createObjectURL(file);
    previewImg.classList.remove('hidden');
    dropText.textContent = file.name;
  });

  // Upload de nova foto
  document.getElementById('form-foto').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = fileInput.files?.[0];
    if (!file) {
      showBanner('Selecione uma foto antes de salvar.', 'error');
      return;
    }

    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Enviando foto...';
    hideBanner();

    try {
      const compressed = await compressImage(file);
      const uniqueName = `${state.usuario.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from('fotos-casal')
        .upload(uniqueName, compressed, { contentType: 'image/jpeg', upsert: false });

      if (uploadError) throw uploadError;

      const { data: pubData } = supabase.storage.from('fotos-casal').getPublicUrl(uniqueName);
      const publicUrl = pubData.publicUrl;

      const { error: rpcError } = await supabase.rpc('adicionar_foto', {
        p_token: state.token,
        p_titulo: document.getElementById('foto-titulo').value.trim(),
        p_legenda: document.getElementById('foto-legenda').value.trim(),
        p_album: document.getElementById('foto-album').value,
        p_data_momento: document.getElementById('foto-data').value,
        p_imagem_url: publicUrl,
        p_storage_path: uniqueName
      });

      if (rpcError) throw rpcError;

      form.reset();
      document.getElementById('foto-data').value = todayIso();
      previewImg.classList.add('hidden');
      dropText.textContent = 'Clique para escolher uma foto';
      showBanner('Recordação guardada com sucesso! ❤', 'success');
      await loadData();
    } catch (err) {
      showBanner(`Erro ao guardar foto: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Guardar na Galeria ❤';
    }
  });

  // Filtros da galeria
  document.getElementById('album-filters').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-album]');
    if (!btn) return;
    state.albumFiltro = btn.dataset.album;
    document.querySelectorAll('#album-filters .chip-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderGaleria();
  });

  document.getElementById('busca-foto').addEventListener('input', (e) => {
    state.buscaFoto = e.target.value;
    renderGaleria();
  });

  // Delegação de clique na galeria (favoritar / abrir modal)
  document.getElementById('galeria-grid').addEventListener('click', (e) => {
    const favBtn = e.target.closest('[data-toggle-fav]');
    if (favBtn) {
      e.stopPropagation();
      toggleFavoritaFoto(favBtn.dataset.toggleFav);
      return;
    }
    const card = e.target.closest('[data-open-foto]');
    if (card) {
      openPhotoModal(card.dataset.openFoto);
    }
  });

  // Modal lightbox
  document.getElementById('btn-close-modal').addEventListener('click', closePhotoModal);
  document.getElementById('photo-modal').addEventListener('click', (e) => {
    if (e.target.id === 'photo-modal') closePhotoModal();
  });
  document.getElementById('btn-modal-fav').addEventListener('click', () => {
    if (state.modalFotoId) toggleFavoritaFoto(state.modalFotoId);
  });
  document.getElementById('btn-modal-delete').addEventListener('click', () => {
    if (state.modalFotoId) deleteFoto(state.modalFotoId);
  });

  // Data inicial do contador de dias juntos
  document.getElementById('btn-set-start-date').addEventListener('click', () => {
    const current = localStorage.getItem(startDateKey()) || todayIso();
    const input = window.prompt('Digite a data do início de vocês (formato AAAA-MM-DD):', current);
    if (!input) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
      showBanner('Use o formato AAAA-MM-DD (ex: 2024-06-12).', 'error');
      return;
    }
    localStorage.setItem(startDateKey(), input.trim());
    renderStats();
  });

  // Filtros de poemas e frases
  document.getElementById('poema-destinatario-filters').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-para]');
    if (!btn) return;
    state.poemaPara = btn.dataset.para;
    document.querySelectorAll('#poema-destinatario-filters .chip-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderPoemas();
  });

  document.getElementById('poema-tipo-filters').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tipo]');
    if (!btn) return;
    state.poemaTipo = btn.dataset.tipo;
    document.querySelectorAll('#poema-tipo-filters .chip-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderPoemas();
  });

  // Novo poema/frase próprio
  document.getElementById('form-poema').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    hideBanner();

    const { error } = await supabase.rpc('adicionar_poema', {
      p_token: state.token,
      p_tipo: document.getElementById('poema-tipo').value,
      p_para_quem: document.getElementById('poema-para').value,
      p_titulo: document.getElementById('poema-titulo').value.trim(),
      p_texto: document.getElementById('poema-texto').value.trim()
    });
    btn.disabled = false;

    if (error) {
      showBanner(`Erro ao salvar declaração: ${error.message}`, 'error');
      return;
    }

    form.reset();
    showBanner('Sua declaração foi salva no álbum! 💌', 'success');
    await loadData();
  });

  // Ações de copiar / favoritar / excluir poemas e bom dia
  document.addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('[data-copy-text]');
    if (copyBtn) {
      copyText(copyBtn.dataset.copyText, copyBtn);
      return;
    }

    const favPoemaBtn = e.target.closest('[data-fav-poema]');
    if (favPoemaBtn) {
      const id = favPoemaBtn.dataset.favPoema;
      if (state.favPoemas.has(id)) state.favPoemas.delete(id);
      else state.favPoemas.add(id);
      localStorage.setItem(FAV_POEMAS_KEY, JSON.stringify([...state.favPoemas]));
      renderPoemas();
      return;
    }

    const delPoemaBtn = e.target.closest('[data-delete-poema]');
    if (delPoemaBtn) {
      const dbId = Number(delPoemaBtn.dataset.deletePoema);
      if (!window.confirm('Excluir este poema/frase escrito por vocês?')) return;
      const { error } = await supabase.rpc('excluir_poema', {
        p_token: state.token,
        p_poema_id: dbId
      });
      if (error) {
        showBanner(`Erro ao excluir: ${error.message}`, 'error');
        return;
      }
      state.poemasCustom = state.poemasCustom.filter((p) => Number(p.id) !== dbId);
      renderStats();
      renderPoemas();
      showBanner('Declaração removida.', 'success');
    }
  });

  // Sugestões de Bom Dia
  document.getElementById('btn-sortear-bom-dia').addEventListener('click', () => {
    const pool = getFilteredBomDia();
    const list = pool.length ? pool : BOM_DIA_SUGESTOES;
    let next = list[Math.floor(Math.random() * list.length)];
    if (list.length > 1 && next.texto === state.bomDiaAtual?.texto) {
      next = list[(list.indexOf(next) + 1) % list.length];
    }
    state.bomDiaAtual = next;
    renderBomDiaHero();
  });

  document.getElementById('btn-copiar-bom-dia').addEventListener('click', (e) => {
    if (state.bomDiaAtual) copyText(state.bomDiaAtual.texto, e.currentTarget);
  });

  document.getElementById('bom-dia-estilo-filters').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-estilo]');
    if (!btn) return;
    state.bomDiaEstilo = btn.dataset.estilo;
    document.querySelectorAll('#bom-dia-estilo-filters .chip-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderBomDiaGrid();
  });

  document.getElementById('bom-dia-para-filters').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bpara]');
    if (!btn) return;
    state.bomDiaPara = btn.dataset.bpara;
    document.querySelectorAll('#bom-dia-para-filters .chip-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderBomDiaGrid();
  });
}

setupTabs();
setupAuth();
setupActions();
restoreSession();
