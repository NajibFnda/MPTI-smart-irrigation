/**
 * AgroCare — Dasbor Pemantauan Lahan, Cuaca Lokal & Jadwal Perawatan Tanaman
 * 100% terhubung ke API & database PostgreSQL/SQLite:
 * - Auth Guard & profil pengguna (edit profil & ganti kata sandi)
 * - Pompa, tandon air, pemakaian listrik, batas kelembapan, lokasi cuaca
 * - CRUD petak lahan & jadwal penyiraman harian
 * - Grafik kelembapan 14 hari dari database & notifikasi dinamis
 * - Simulasi sensor & otomatisasi penyiraman berbasis cuaca Open-Meteo
 */

document.addEventListener('DOMContentLoaded', () => {
  /* =========================================================================
     0. Auth Guard, Token Helpers & Profile UI
     ========================================================================= */
  const CURRENT_USER_KEY = 'irigasi_cerdas_current_user';
  const TOKEN_KEY = 'irigasi_cerdas_token';

  const authToken = (() => {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  })();

  if (!authToken) {
    window.location.replace('/login?auth=required');
    return;
  }

  function clearSessionAndRedirect(reason = 'expired') {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(CURRENT_USER_KEY);
    } catch {
      // Ignore storage errors
    }
    window.location.replace(`/login?auth=${reason}`);
  }

  async function apiRequest(url, options = {}) {
    const headers = {
      ...(options.headers || {}),
      Authorization: `Bearer ${authToken}`,
    };
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      clearSessionAndRedirect('expired');
      throw new Error('Unauthorized');
    }
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : {};
    return { status: res.status, ok: res.ok, data };
  }

  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatRupiah(amount) {
    return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
  }

  function formatDecimalId(val, digits = 1) {
    return Number(val || 0).toLocaleString('id-ID', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  const COMMON_WEAK_PASSWORDS = new Set([
    'password',
    'password1',
    'password123',
    '12345678',
    '123456789',
    '1234567890',
    'qwerty123',
    'qwertyui',
    'admin123',
    'admin1234',
    'agrocare123',
    'irigasi123',
    'indonesia',
    'indonesia1',
    'bismillah1',
    'bismillah123',
    'rahasia123',
    'abc12345',
    'abcd1234',
    '11111111',
    '00000000',
  ]);

  function evaluatePasswordStrength(password, context = {}) {
    const pw = String(password || '');
    const pwLower = pw.toLowerCase();
    const pwAlphaNum = pwLower.replace(/[^a-z0-9]/g, '');

    const hasLength = pw.length >= 8;
    const hasCase = /[a-z]/.test(pw) && /[A-Z]/.test(pw);
    const hasNumber = /\d/.test(pw);
    const hasSymbol = /[^A-Za-z0-9]/.test(pw);
    const isCommon = COMMON_WEAK_PASSWORDS.has(pwLower) || COMMON_WEAK_PASSWORDS.has(pwAlphaNum);

    const cleanName = String(context.fullName || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const cleanUser = String(context.username || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const emailLocal = String(context.email || '')
      .toLowerCase()
      .split('@')[0]
      .replace(/[^a-z0-9]/g, '');

    const containsName = cleanName.length >= 4 && pwAlphaNum.includes(cleanName);
    const containsUser = cleanUser.length >= 4 && pwAlphaNum.includes(cleanUser);
    const containsEmail = emailLocal.length >= 4 && pwAlphaNum.includes(emailLocal);
    const isUnique = !isCommon && !containsName && !containsUser && !containsEmail;

    let errorMessage = '';
    if (!hasLength) {
      errorMessage = 'Kata sandi baru minimal harus 8 karakter.';
    } else if (!hasCase) {
      errorMessage = 'Kata sandi baru wajib mengandung huruf besar (A–Z) dan huruf kecil (a–z).';
    } else if (!hasNumber) {
      errorMessage = 'Kata sandi baru wajib mengandung minimal 1 angka (0–9).';
    } else if (isCommon) {
      errorMessage = 'Kata sandi terlalu umum dan mudah ditebak. Gunakan kombinasi lain.';
    } else if (containsName) {
      errorMessage = 'Kata sandi tidak boleh sama atau mengandung nama lengkap Anda.';
    } else if (containsUser) {
      errorMessage = 'Kata sandi tidak boleh mengandung username Anda.';
    } else if (containsEmail) {
      errorMessage = 'Kata sandi tidak boleh mengandung alamat email Anda.';
    }

    const ok = !errorMessage;
    let level = 1;
    let label = 'Lemah';
    let barColor = 'bg-rose-500';
    let textColor = 'text-rose-600';

    if (ok && (hasSymbol || pw.length >= 12)) {
      level = 4;
      label = 'Sangat Kuat';
      barColor = 'bg-brand-700';
      textColor = 'text-brand-700';
    } else if (ok) {
      level = 3;
      label = 'Kuat';
      barColor = 'bg-brand-600';
      textColor = 'text-brand-700';
    } else if ((hasLength && (hasCase || hasNumber)) || (hasCase && hasNumber)) {
      level = 2;
      label = 'Sedang (Belum Memenuhi)';
      barColor = 'bg-amber-500';
      textColor = 'text-amber-700';
    }

    return {
      ok,
      message: errorMessage,
      level,
      label,
      barColor,
      textColor,
      checks: { hasLength, hasCase, hasNumber, isUnique },
    };
  }

  function renderProfilePasswordMeter(container, password, context = {}) {
    if (!container) return;
    if (!password) {
      container.classList.add('hidden');
      container.innerHTML = '';
      return;
    }
    const ev = evaluatePasswordStrength(password, context);
    const barsHtml = [1, 2, 3, 4]
      .map(
        (i) =>
          `<span class="h-1.5 flex-1 rounded-full transition-colors ${i <= ev.level ? ev.barColor : 'bg-slate-200'}"></span>`
      )
      .join('');
    const rulePill = (passed, text) =>
      `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
        passed ? 'bg-[#DCFCE7] text-brand-800' : 'bg-white text-slate-500 border border-slate-200'
      }">${passed ? '✓' : '•'} ${text}</span>`;

    container.classList.remove('hidden');
    container.innerHTML = `
      <div class="flex items-center justify-between text-[11.5px]">
        <span class="font-semibold text-slate-600">Kekuatan Sandi Baru</span>
        <span class="font-bold ${ev.textColor}">${ev.label}</span>
      </div>
      <div class="flex gap-1.5">${barsHtml}</div>
      <div class="flex flex-wrap gap-1.5 pt-0.5">
        ${rulePill(ev.checks.hasLength, 'Min. 8 karakter')}
        ${rulePill(ev.checks.hasCase, 'Huruf besar & kecil')}
        ${rulePill(ev.checks.hasNumber, 'Angka (0–9)')}
        ${rulePill(ev.checks.isUnique, 'Unik (bukan nama/email)')}
      </div>
    `;
  }

  const headerUserName = document.getElementById('header-user-name');
  const headerUserRole = document.getElementById('header-user-role');
  const headerUserInitials = document.getElementById('header-user-initials');
  const headerAdminBadge = document.getElementById('header-admin-badge');
  const sidebarAdminSection = document.getElementById('sidebar-admin-section');
  const popoverUserName = document.getElementById('popover-user-name');
  const popoverUserRole = document.getElementById('popover-user-role');
  const popoverUserEmail = document.getElementById('popover-user-email');
  const greetingHeading = document.getElementById('greeting-heading');
  const userMenuBtn = document.getElementById('user-menu-btn');
  const userMenuPopover = document.getElementById('user-menu-popover');
  const btnLogout = document.getElementById('btn-logout');

  let activeUser = {
    id: null,
    fullName: 'Pengguna',
    farmName: 'Pemilik Lahan',
    email: null,
    role: 'user',
    emailVerified: false,
  };

  function getInitials(name) {
    const parts = String(name || 'Pengguna').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function applyUserProfile(user) {
    if (!user?.fullName) return;
    activeUser = { ...activeUser, ...user, role: user.role || activeUser.role || 'user' };
    const displayName = activeUser.fullName;
    const displayRole = activeUser.farmName || 'Pemilik Lahan';
    const initials = getInitials(displayName);
    const isAdmin = activeUser.role === 'admin';

    document.title = `AgroCare — Dasbor Lahan ${displayName}`;
    if (headerUserName) headerUserName.textContent = displayName;
    if (headerUserRole) headerUserRole.textContent = displayRole;
    if (headerUserInitials) headerUserInitials.textContent = initials;
    if (headerAdminBadge) headerAdminBadge.classList.toggle('hidden', !isAdmin);
    if (sidebarAdminSection) sidebarAdminSection.classList.toggle('hidden', !isAdmin);
    if (popoverUserName) popoverUserName.textContent = displayName;
    if (popoverUserRole) popoverUserRole.textContent = isAdmin ? `${displayRole} • Admin` : displayRole;
    if (popoverUserEmail && activeUser.email) {
      popoverUserEmail.textContent = activeUser.emailVerified
        ? `✓ ${activeUser.email}`
        : activeUser.email;
      popoverUserEmail.classList.remove('hidden');
    }
    updateClock();
  }

  try {
    const rawUser = localStorage.getItem(CURRENT_USER_KEY);
    if (rawUser) applyUserProfile(JSON.parse(rawUser));
  } catch {
    // Ignore storage read errors
  }

  userMenuBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = userMenuPopover?.classList.contains('hidden');
    userMenuPopover?.classList.toggle('hidden', !isHidden);
    userMenuBtn.setAttribute('aria-expanded', String(isHidden));
  });

  document.addEventListener('click', (e) => {
    if (
      userMenuPopover &&
      !userMenuPopover.classList.contains('hidden') &&
      !userMenuPopover.contains(e.target) &&
      !userMenuBtn?.contains(e.target)
    ) {
      userMenuPopover.classList.add('hidden');
      userMenuBtn?.setAttribute('aria-expanded', 'false');
    }
  });

  btnLogout?.addEventListener('click', () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(CURRENT_USER_KEY);
    } catch {
      // Ignore storage errors
    }
  });

  /* =========================================================================
     1. Real-time Date, Clock & Dynamic Time Greeting (WIB)
     ========================================================================= */
  const liveDateEl = document.getElementById('live-date');
  const liveClockEl = document.getElementById('live-clock');

  const dateFormatter = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  function getTimeGreeting(hour) {
    if (hour >= 4 && hour < 11) return 'Selamat Pagi';
    if (hour >= 11 && hour < 15) return 'Selamat Siang';
    if (hour >= 15 && hour < 18) return 'Selamat Sore';
    return 'Selamat Malam';
  }

  function updateClock() {
    const now = new Date();
    const hour = now.getHours();

    if (greetingHeading) {
      const greetingText = `${getTimeGreeting(hour)}, ${activeUser.fullName}!`;
      if (greetingHeading.textContent !== greetingText) {
        greetingHeading.textContent = greetingText;
      }
    }
    if (liveDateEl) liveDateEl.textContent = dateFormatter.format(now);
    if (liveClockEl) {
      const hh = String(hour).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');
      liveClockEl.textContent = `${hh}:${mm}:${ss} WIB`;
    }
  }

  updateClock();
  setInterval(updateClock, 1000);

  /* =========================================================================
     2. Toast Helper
     ========================================================================= */
  const toastContainer = document.getElementById('toast-container');

  function showToast(message, variant = 'success') {
    if (!toastContainer) return;
    const toast = document.createElement('div');
    const colorClass =
      variant === 'error'
        ? 'bg-rose-600 text-white border-rose-500'
        : variant === 'info'
          ? 'bg-slate-800 text-white border-slate-700'
          : 'bg-brand-700 text-white border-brand-600';

    toast.className = `toast-enter pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-[13px] font-semibold ${colorClass}`;
    toast.innerHTML = `
      <span class="w-2 h-2 rounded-full bg-white/90 flex-shrink-0"></span>
      <span>${escapeHtml(message)}</span>
    `;
    toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(6px)';
      toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 2800);
  }

  /* =========================================================================
     3. Mobile Collapsible Sidebar Drawer
     ========================================================================= */
  const sidebar = document.getElementById('sidebar');
  const sidebarOverlay = document.getElementById('sidebar-overlay');
  const menuToggleBtn = document.getElementById('menu-toggle-btn');
  const sidebarCloseBtn = document.getElementById('sidebar-close-btn');

  function setSidebarOpen(open) {
    if (!sidebar || !sidebarOverlay) return;
    sidebar.classList.toggle('is-open', open);
    sidebarOverlay.classList.toggle('is-open', open);
    menuToggleBtn?.setAttribute('aria-expanded', String(open));
  }

  menuToggleBtn?.addEventListener('click', () => {
    setSidebarOpen(!sidebar?.classList.contains('is-open'));
  });
  sidebarCloseBtn?.addEventListener('click', () => setSidebarOpen(false));
  sidebarOverlay?.addEventListener('click', () => setSidebarOpen(false));

  /* =========================================================================
     4. Core State (Synchronized with PostgreSQL / SQLite)
     ========================================================================= */
  const state = {
    isPumpOn: false,
    pumpMode: 'otomatis',
    minMoistureThreshold: 45,
    maxMoistureThreshold: 75,
    locationName: 'Semarang, Jawa Tengah',
    latitude: -6.9932,
    longitude: 110.4203,
    tankLevelPct: 85,
    tankCapacityLiters: 2000,
    waterUsedLiters: 320,
    waterSavedLiters: 1450,
    energyKwh: 22.1,
    tariffPerKwh: 1445,
    plots: [],
    schedules: [],
    activities: [],
    moistureHistory: [],
  };

  const weatherState = {
    loaded: false,
    weatherCode: 0,
    temp: '--',
    condition: 'Memuat...',
    iconType: 'partly',
    humidity: '--',
    wind: '--',
    rainChance: 0,
    shouldSkipRain: false,
    bannerTone: 'safe',
    bannerText: 'Memuat data...',
    adviceShort: 'Memuat...',
    adviceLong: 'Mengambil data prakiraan cuaca terbaru untuk lokasi lahan...',
    updatedAt: '-',
    forecast: [],
  };

  let notificationsRead = false;
  let lastNotificationSignature = '';
  let rainDelayLogged = false;
  let simActiveTicks = 0;
  const triggeredScheduleKeys = new Set();

  /* =========================================================================
     4b. Crop Moisture Knowledge Base & Custom Confirm Modal
     ========================================================================= */
  const CROP_PRESETS = [
    { match: ['cabai', 'cabe'], label: 'Cabai', min: 60, max: 75, ideal: 68, tip: 'Cabai menyukai tanah lembap merata namun tidak tergenang agar akar tetap sehat.' },
    { match: ['tomat'], label: 'Tomat', min: 60, max: 80, ideal: 70, tip: 'Tomat butuh kelembapan stabil 60–80% supaya buah tidak pecah dan daun segar.' },
    { match: ['melon'], label: 'Melon', min: 55, max: 70, ideal: 63, tip: 'Melon optimal di 55–70%; terlalu basah menjelang panen dapat mengurangi kemanisan.' },
    { match: ['selada', 'sawi', 'bayam', 'kangkung'], label: 'Sayuran Daun', min: 70, max: 85, ideal: 78, tip: 'Sayuran daun berakar dangkal memerlukan kelembapan tinggi sekitar 70–85%.' },
    { match: ['padi'], label: 'Padi', min: 75, max: 90, ideal: 82, tip: 'Padi membutuhkan pasokan air tinggi (75–90%) terutama pada fase pertumbuhan.' },
    { match: ['jagung'], label: 'Jagung', min: 55, max: 75, ideal: 65, tip: 'Jagung tumbuh optimal di kelembapan sedang 55–75% dengan drainase baik.' },
    { match: ['stroberi', 'strawberry'], label: 'Stroberi', min: 65, max: 80, ideal: 72, tip: 'Stroberi sensitif kekeringan; jaga kelembapan stabil di kisaran 65–80%.' },
    { match: ['bawang'], label: 'Bawang Merah', min: 50, max: 70, ideal: 60, tip: 'Bawang merah menyukai tanah gembur lembap 50–70% tanpa genangan.' },
    { match: ['timun', 'mentimun'], label: 'Timun', min: 65, max: 80, ideal: 72, tip: 'Timun kaya air dan membutuhkan kelembapan konsisten di rentang 65–80%.' },
    { match: ['terong'], label: 'Terong', min: 60, max: 75, ideal: 68, tip: 'Terong optimal di kelembapan 60–75% untuk mendukung pembungaan dan buah.' },
  ];

  function getCropRecommendation(cropName) {
    const clean = String(cropName || '').trim();
    const lower = clean.toLowerCase();
    if (!lower) return null;
    const found = CROP_PRESETS.find((c) => c.match.some((kw) => lower.includes(kw)));
    if (found) return found;
    return {
      label: clean,
      min: 50,
      max: 75,
      ideal: 65,
      tip: 'Rentang kelembapan umum tanaman hortikultura berada di 50–75%.',
    };
  }

  function getCropMoistureBadge(cropName, moisture) {
    const rec = getCropRecommendation(cropName);
    const minVal = rec ? rec.min : state.minMoistureThreshold;
    const maxVal = rec ? rec.max : state.maxMoistureThreshold;
    if (moisture < minVal) {
      return { text: 'Kering', cls: 'bg-rose-50 text-rose-700', textCls: 'text-rose-600', range: `${minVal}–${maxVal}%` };
    }
    if (moisture > maxVal) {
      return { text: 'Basah', cls: 'bg-sky-50 text-sky-700', textCls: 'text-sky-700', range: `${minVal}–${maxVal}%` };
    }
    return { text: 'Ideal', cls: 'bg-[#E8F5E9] text-brand-700', textCls: 'text-slate-800', range: `${minVal}–${maxVal}%` };
  }

  const modalConfirm = document.getElementById('modal-confirm');
  const modalConfirmTitle = document.getElementById('modal-confirm-title');
  const modalConfirmMessage = document.getElementById('modal-confirm-message');
  const modalConfirmIcon = document.getElementById('modal-confirm-icon');
  const modalConfirmOk = document.getElementById('modal-confirm-ok');
  const modalConfirmCancel = document.getElementById('modal-confirm-cancel');
  let confirmResolver = null;

  function closeConfirmModal(result = false) {
    modalConfirm?.classList.add('hidden');
    if (confirmResolver) {
      const resolve = confirmResolver;
      confirmResolver = null;
      resolve(result);
    }
  }

  function openConfirmModal({
    title = 'Konfirmasi Aksi',
    message = 'Apakah Anda yakin ingin melanjutkan?',
    confirmLabel = 'Lanjutkan',
    variant = 'warning',
  } = {}) {
    if (!modalConfirm) return Promise.resolve(true);
    if (confirmResolver) closeConfirmModal(false);

    if (modalConfirmTitle) modalConfirmTitle.textContent = title;
    if (modalConfirmMessage) modalConfirmMessage.textContent = message;
    if (modalConfirmOk) {
      modalConfirmOk.textContent = confirmLabel;
      modalConfirmOk.className =
        variant === 'danger'
          ? 'px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors'
          : variant === 'primary'
            ? 'px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold transition-colors'
            : 'px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors';
    }
    if (modalConfirmIcon) {
      modalConfirmIcon.className =
        variant === 'danger'
          ? 'w-10 h-10 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center flex-shrink-0'
          : variant === 'primary'
            ? 'w-10 h-10 rounded-2xl bg-brand-100 text-brand-700 flex items-center justify-center flex-shrink-0'
            : 'w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center flex-shrink-0';
    }

    modalConfirm.classList.remove('hidden');
    modalConfirmOk?.focus();
    return new Promise((resolve) => {
      confirmResolver = resolve;
    });
  }

  modalConfirmOk?.addEventListener('click', () => closeConfirmModal(true));
  modalConfirmCancel?.addEventListener('click', () => closeConfirmModal(false));
  modalConfirm?.addEventListener('click', (e) => {
    if (e.target === modalConfirm) closeConfirmModal(false);
  });

  // DOM refs: Summary Cards
  const cardSoilLabel = document.getElementById('card-soil-label');
  const cardSoilValue = document.getElementById('card-soil-value');
  const cardSoilSubtext = document.getElementById('card-soil-subtext');
  const btnResetSoil = document.getElementById('btn-reset-soil');
  const cardTankLiters = document.getElementById('card-tank-liters');
  const cardTankValue = document.getElementById('card-tank-value');
  const cardTankSubtext = document.getElementById('card-tank-subtext');
  const btnRefillTank = document.getElementById('btn-refill-tank');
  const cardEnergyKwh = document.getElementById('card-energy-kwh');
  const cardEnergyCost = document.getElementById('card-energy-cost');
  const cardEnergySubtext = document.getElementById('card-energy-subtext');
  const btnResetEnergy = document.getElementById('btn-reset-energy');

  const pumpSwitch = document.getElementById('pump-switch');
  const pumpSwitchKnob = document.getElementById('pump-switch-knob');
  const pumpStatusBadge = document.getElementById('pump-status-badge');
  const pumpStatusDot = document.getElementById('pump-status-dot');
  const pumpStatusText = document.getElementById('pump-status-text');
  const pumpSubtext = document.getElementById('pump-subtext');
  const pumpCardIcon = document.getElementById('pump-card-icon');
  const modeBtnAuto = document.getElementById('mode-btn-auto');
  const modeBtnManual = document.getElementById('mode-btn-manual');

  const activityListEl = document.getElementById('activity-list');
  const plotsTableBody = document.getElementById('plots-table-body');
  const weatherLocationLabel = document.getElementById('weather-location-label');
  const notifListEl = document.getElementById('notif-list');
  const notifDot = document.getElementById('notif-dot');

  /* =========================================================================
     5. Renderers for Cards, Notifications, Activities, Plots & Chart
     ========================================================================= */
  function renderSoilSummaryCard() {
    if (!cardSoilValue || state.plots.length === 0) return;
    const count = state.plots.length;
    const avg = Math.round(
      state.plots.reduce((sum, p) => sum + Number(p.moisture || 0), 0) / count
    );

    let condition = 'Lembap';
    let subtext = `Rata-rata ${count} petak • Ideal untuk tanaman`;
    if (avg < state.minMoistureThreshold) {
      condition = 'Kering';
      subtext = `Rata-rata ${count} petak • Di bawah batas, perlu disiram`;
    } else if (avg > state.maxMoistureThreshold + 7) {
      condition = 'Basah';
      subtext = `Rata-rata ${count} petak • Air melimpah, tunda siram`;
    }
    if (cardSoilLabel) cardSoilLabel.textContent = `Kondisi Tanah (Rata-rata ${count} Petak)`;
    cardSoilValue.textContent = `${condition} (${avg}%)`;
    if (cardSoilSubtext) cardSoilSubtext.textContent = subtext;
  }

  function renderTankAndEnergyCards() {
    const liters = Math.round((state.tankLevelPct / 100) * state.tankCapacityLiters);
    if (cardTankLiters) cardTankLiters.textContent = `${liters.toLocaleString('id-ID')} Liter`;
    if (cardTankValue) cardTankValue.textContent = `${state.tankLevelPct}% Penuh`;
    if (cardTankSubtext) {
      if (state.tankLevelPct <= 25) {
        cardTankSubtext.textContent = 'Air menipis — klik Isi untuk isi ulang';
        cardTankSubtext.className = 'text-[12.5px] font-semibold text-rose-600 mt-2';
      } else if (state.tankLevelPct >= 95) {
        cardTankSubtext.textContent = 'Tandon penuh & siap menyiram';
        cardTankSubtext.className = 'text-[12.5px] font-medium text-sky-700 mt-2';
      } else {
        cardTankSubtext.textContent = 'Aman dari meluber';
        cardTankSubtext.className = 'text-[12.5px] font-medium text-sky-700 mt-2';
      }
    }

    const estCost = Math.round(state.energyKwh * state.tariffPerKwh);
    if (cardEnergyKwh) cardEnergyKwh.textContent = `${formatDecimalId(state.energyKwh, 1)} kWh`;
    if (cardEnergyCost) cardEnergyCost.textContent = formatRupiah(estCost);
    if (cardEnergySubtext) {
      cardEnergySubtext.textContent = `Tarif ${formatRupiah(state.tariffPerKwh)}/kWh • Bulan ini`;
    }
  }

  function renderPumpState() {
    const isOn = state.isPumpOn;
    const isAuto = state.pumpMode === 'otomatis';
    const modeLabel = isAuto ? 'Otomatis' : 'Manual';

    if (pumpSwitch && pumpSwitchKnob) {
      pumpSwitch.setAttribute('aria-checked', String(isOn));
      pumpSwitch.classList.toggle('bg-brand-600', isOn);
      pumpSwitch.classList.toggle('bg-slate-300', !isOn);
      pumpSwitchKnob.style.transform = isOn ? 'translateX(24px)' : 'translateX(0px)';
    }

    if (modeBtnAuto && modeBtnManual) {
      modeBtnAuto.className = isAuto
        ? 'px-2.5 py-1 rounded-full text-[11px] font-bold transition-all bg-purple-600 text-white shadow-sm'
        : 'px-2.5 py-1 rounded-full text-[11px] font-semibold text-slate-600 hover:text-slate-900 transition-all';
      modeBtnManual.className = !isAuto
        ? 'px-2.5 py-1 rounded-full text-[11px] font-bold transition-all bg-purple-600 text-white shadow-sm'
        : 'px-2.5 py-1 rounded-full text-[11px] font-semibold text-slate-600 hover:text-slate-900 transition-all';
      modeBtnAuto.setAttribute('aria-pressed', String(isAuto));
      modeBtnManual.setAttribute('aria-pressed', String(!isAuto));
    }

    if (pumpStatusText) pumpStatusText.textContent = `${isOn ? 'NYALA' : 'MATI'} (${modeLabel})`;

    if (pumpStatusBadge && pumpStatusDot && pumpCardIcon) {
      if (isOn) {
        pumpStatusBadge.className =
          'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[15px] font-extrabold bg-[#DCFCE7] text-[#166534] transition-colors';
        pumpStatusDot.className = 'w-2 h-2 rounded-full bg-brand-600 animate-pulse';
        pumpCardIcon.className =
          'w-10 h-10 rounded-xl bg-[#DCF1E1] text-brand-700 flex items-center justify-center transition-colors';
      } else {
        pumpStatusBadge.className =
          'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[15px] font-extrabold bg-[#E8E0FA] text-purple-900 transition-colors';
        pumpStatusDot.className = 'w-2 h-2 rounded-full bg-slate-500';
        pumpCardIcon.className =
          'w-10 h-10 rounded-xl bg-[#E8E0FA] text-purple-700 flex items-center justify-center transition-colors';
      }
    }

    if (pumpSubtext) {
      if (isOn && isAuto) {
        pumpSubtext.textContent = 'Pompa menyala otomatis menyiram lahan';
      } else if (isOn && !isAuto) {
        pumpSubtext.textContent = `Pompa dinyalakan manual oleh ${activeUser.fullName}`;
      } else if (!isOn && !isAuto) {
        pumpSubtext.textContent = 'Mode manual • Pompa dimatikan';
      } else {
        pumpSubtext.textContent = `Otomatis aktif (siram < ${state.minMoistureThreshold}%)`;
      }
    }
  }

  function renderNotifications() {
    if (!notifListEl) return;
    const alerts = [];

    // 1. Watering plots
    state.plots
      .filter((p) => p.pumpOn)
      .forEach((p) => {
        alerts.push({
          tone: 'bg-brand-50 border-brand-100',
          title: `${p.name} sedang disiram`,
          desc: `Kelembapan ${p.moisture}% (${p.crop}) • target berhenti di ${state.maxMoistureThreshold}%.`,
        });
      });

    // 2. Dry plots
    state.plots
      .filter((p) => !p.pumpOn && p.moisture < state.minMoistureThreshold)
      .forEach((p) => {
        alerts.push({
          tone: 'bg-rose-50 border-rose-100',
          title: `${p.name} tanah mulai kering (${p.moisture}%)`,
          desc:
            weatherState.shouldSkipRain
              ? `Penyiraman ditunda (${weatherState.condition}, peluang hujan ${weatherState.rainChance}%).`
              : `Di bawah batas minimum ${state.minMoistureThreshold}%.`,
        });
      });

    // 3. Real Open-Meteo rain alert
    if (weatherState.loaded) {
      if (weatherState.shouldSkipRain) {
        alerts.push({
          tone: 'bg-amber-50 border-amber-100',
          title: `${weatherState.condition} / peluang hujan ${weatherState.rainChance}% di ${state.locationName}`,
          desc: 'Sistem menunda jadwal siram otomatis untuk menghemat air tandon.',
        });
      } else if (weatherState.bannerTone === 'watch') {
        alerts.push({
          tone: 'bg-amber-50 border-amber-100',
          title: `Cuaca ${state.locationName}: ${weatherState.temp}°C ${weatherState.condition}`,
          desc: `Peluang hujan ${weatherState.rainChance}% • ${weatherState.adviceShort}.`,
        });
      } else {
        alerts.push({
          tone: 'bg-sky-50 border-sky-100',
          title: `Cuaca ${state.locationName}: ${weatherState.temp}°C ${weatherState.condition}`,
          desc: `Peluang hujan ${weatherState.rainChance}% • aman untuk penyiraman.`,
        });
      }
    }

    // 4. Tank status
    if (state.tankLevelPct <= 25) {
      alerts.push({
        tone: 'bg-rose-50 border-rose-100',
        title: `Sisa air tandon menipis (${state.tankLevelPct}%)`,
        desc: 'Klik tombol "Isi" pada kartu Sisa Air Tandon untuk mengisi ulang.',
      });
    } else {
      const liters = Math.round((state.tankLevelPct / 100) * state.tankCapacityLiters);
      alerts.push({
        tone: 'bg-sky-50 border-sky-100',
        title: `Tandon air aman (${state.tankLevelPct}% penuh)`,
        desc: `Tersedia sekitar ${liters.toLocaleString('id-ID')} liter untuk penyiraman.`,
      });
    }

    // 5. Active schedule summary
    const enabledSchedules = state.schedules.filter((s) => s.enabled);
    if (enabledSchedules.length > 0) {
      const first = enabledSchedules[0];
      alerts.push({
        tone: 'bg-purple-50 border-purple-100',
        title: `${enabledSchedules.length} jadwal penyiraman harian aktif`,
        desc: `Terdekat: ${first.label} pukul ${first.timeWib} WIB (${first.plotTarget}).`,
      });
    }

    const sig = alerts.map((a) => a.title).join('|');
    if (sig !== lastNotificationSignature) {
      lastNotificationSignature = sig;
      notificationsRead = false;
    }

    notifDot?.classList.toggle('hidden', notificationsRead || alerts.length === 0);

    notifListEl.innerHTML = alerts
      .slice(0, 5)
      .map(
        (a) => `
        <li class="p-2.5 rounded-xl border ${a.tone} text-slate-700">
          <p class="font-semibold text-slate-900">${escapeHtml(a.title)}</p>
          <p class="text-slate-500 mt-0.5">${escapeHtml(a.desc)}</p>
        </li>
      `
      )
      .join('');
  }

  function renderActivities() {
    if (!activityListEl || state.activities.length === 0) return;

    const toneStyles = {
      green: {
        box: 'bg-[#E8F5E9] text-brand-600',
        pill: 'bg-[#E8F5E9] text-brand-700',
        icon: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
      },
      amber: {
        box: 'bg-[#FEF3C7] text-amber-600',
        pill: 'bg-[#FEF3C7] text-amber-700',
        icon: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/></svg>',
      },
      blue: {
        box: 'bg-[#E0F2FE] text-sky-600',
        pill: 'bg-[#E0F2FE] text-sky-700',
        icon: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>',
      },
      purple: {
        box: 'bg-[#EDE9FE] text-purple-600',
        pill: 'bg-[#EDE9FE] text-purple-700',
        icon: '<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
      },
    };

    activityListEl.innerHTML = state.activities
      .slice(0, 4)
      .map((item) => {
        const style = toneStyles[item.tone] || toneStyles.green;
        return `
          <li class="flex items-center justify-between gap-3 p-2.5 -mx-2 rounded-xl hover:bg-slate-50/80 transition-colors">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl ${style.box} flex items-center justify-center flex-shrink-0" aria-hidden="true">
                ${style.icon}
              </div>
              <div class="min-w-0">
                <p class="text-[13.5px] font-bold text-slate-900 truncate">${escapeHtml(item.title)}</p>
                <p class="text-[12px] text-slate-500 truncate">${escapeHtml(item.subtitle)}</p>
              </div>
            </div>
            <span class="flex-shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold ${style.pill}">
              ${escapeHtml(item.tag)}
            </span>
          </li>
        `;
      })
      .join('');
  }

  function renderPlotsTable() {
    if (!plotsTableBody) return;
    const avatarPalette = [
      'bg-[#E8F5E9] text-brand-700',
      'bg-[#FEF3C7] text-amber-700',
      'bg-[#EDE9FE] text-purple-700',
      'bg-[#E0F2FE] text-sky-700',
    ];

    plotsTableBody.innerHTML = state.plots
      .map((plot, idx) => {
        const avatarClass = avatarPalette[idx % avatarPalette.length];
        const cropBadge = getCropMoistureBadge(plot.crop, plot.moisture);
        const statusBtn = plot.pumpOn
          ? `<button type="button" data-quick-toggle-plot="${plot.id}" title="Klik untuk mematikan" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold bg-[#E8F5E9] hover:bg-brand-100 text-brand-700 transition-colors"><span class="w-1.5 h-1.5 rounded-full bg-brand-600 animate-pulse"></span>Menyiram (ON)</button>`
          : `<button type="button" data-quick-toggle-plot="${plot.id}" title="Klik untuk menyiram" class="inline-flex items-center px-2.5 py-1 rounded-full text-[12px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors">Mati (Cukup Air)</button>`;

        return `
          <tr class="hover:bg-slate-50/70 transition-colors">
            <td class="py-3.5 pr-4">
              <div class="flex items-center gap-3">
                <span class="w-8 h-8 rounded-full ${avatarClass} text-[11px] font-bold flex items-center justify-center flex-shrink-0">${escapeHtml(plot.code)}</span>
                <span class="font-bold text-slate-900">${escapeHtml(plot.name)}</span>
              </div>
            </td>
            <td class="py-3.5 px-3">
              <p class="font-semibold text-slate-700">${escapeHtml(plot.crop)}</p>
              <p class="text-[11px] text-slate-400">Ideal ${cropBadge.range}</p>
            </td>
            <td class="py-3.5 px-3">
              <div class="flex items-center gap-1.5">
                <span class="font-bold ${cropBadge.textCls}">${plot.moisture}%</span>
                <span class="px-1.5 py-0.5 rounded-md text-[10.5px] font-bold ${cropBadge.cls}">${cropBadge.text}</span>
              </div>
            </td>
            <td class="py-3.5 px-3">${statusBtn}</td>
            <td class="py-3.5 px-3 text-right text-slate-500 text-[12.5px]">${escapeHtml(plot.updated)}</td>
            <td class="py-3.5 pl-3 text-right">
              <div class="inline-flex items-center gap-1">
                <button type="button" data-edit-plot="${plot.id}" class="px-2 py-1 rounded-lg text-[11.5px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900">Edit</button>
                <button type="button" data-delete-plot="${plot.id}" class="px-2 py-1 rounded-lg text-[11.5px] font-semibold text-rose-600 hover:bg-rose-50">Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    plotsTableBody.querySelectorAll('[data-quick-toggle-plot]').forEach((btn) => {
      btn.addEventListener('click', () => togglePlotPump(Number(btn.getAttribute('data-quick-toggle-plot'))));
    });
    plotsTableBody.querySelectorAll('[data-edit-plot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const plot = state.plots.find((p) => p.id === Number(btn.getAttribute('data-edit-plot')));
        if (plot) openPlotModal(plot);
      });
    });
    plotsTableBody.querySelectorAll('[data-delete-plot]').forEach((btn) => {
      btn.addEventListener('click', () => deletePlotById(Number(btn.getAttribute('data-delete-plot'))));
    });
  }

  function applyDashboardSnapshot(snapshot) {
    if (snapshot.user) {
      applyUserProfile(snapshot.user);
      try {
        localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(snapshot.user));
      } catch {
        // Ignore storage error
      }
    }
    if (snapshot.settings) {
      state.isPumpOn = Boolean(snapshot.settings.isPumpOn);
      state.pumpMode = snapshot.settings.pumpMode || 'otomatis';
      state.minMoistureThreshold = Number(snapshot.settings.minMoistureThreshold ?? 45);
      state.maxMoistureThreshold = Number(snapshot.settings.maxMoistureThreshold ?? 75);
      state.locationName = snapshot.settings.locationName || 'Semarang, Jawa Tengah';
      state.latitude = Number(snapshot.settings.latitude ?? -6.9932);
      state.longitude = Number(snapshot.settings.longitude ?? 110.4203);
      state.tankLevelPct = Number(snapshot.settings.tankLevelPct ?? 85);
      state.tankCapacityLiters = Number(snapshot.settings.tankCapacityLiters ?? 2000);
      state.waterUsedLiters = Number(snapshot.settings.waterUsedLiters ?? 320);
      state.waterSavedLiters = Number(snapshot.settings.waterSavedLiters ?? 1450);
      state.energyKwh = Number(snapshot.settings.energyKwh ?? 22.1);
      state.tariffPerKwh = Number(snapshot.settings.tariffPerKwh ?? 1445);
    }
    if (Array.isArray(snapshot.plots)) state.plots = snapshot.plots;
    if (Array.isArray(snapshot.schedules)) state.schedules = snapshot.schedules;
    if (Array.isArray(snapshot.activities)) state.activities = snapshot.activities;
    if (Array.isArray(snapshot.moistureHistory)) state.moistureHistory = snapshot.moistureHistory;

    if (weatherLocationLabel) weatherLocationLabel.textContent = state.locationName;

    renderPumpState();
    renderSoilSummaryCard();
    renderTankAndEnergyCards();
    renderPlotsTable();
    renderActivities();
    renderMoistureChart();
    renderNotifications();

    if (currentNav !== 'dashboard' && currentNav !== 'admin') renderSecondaryView(currentNav);
  }

  async function persistSettings(payload, toastMessage) {
    try {
      const { ok, data } = await apiRequest('/api/pump', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!ok || !data.ok) {
        if (toastMessage !== null) showToast(data.message || 'Gagal menyimpan pengaturan.', 'error');
        return false;
      }
      applyDashboardSnapshot(data);
      if (toastMessage) showToast(toastMessage);
      return true;
    } catch {
      if (toastMessage !== null) showToast('Koneksi server terganggu saat menyimpan data.', 'error');
      return false;
    }
  }

  async function togglePlotPump(plotId) {
    const target = state.plots.find((p) => p.id === plotId);
    if (!target) return;
    const nextPump = !target.pumpOn;

    if (nextPump && state.tankLevelPct <= 5) {
      showToast('Air tandon habis! Klik tombol "Isi" pada kartu tandon terlebih dahulu.', 'error');
      return;
    }

    try {
      const { ok, data } = await apiRequest('/api/plots', {
        method: 'PATCH',
        body: JSON.stringify({ id: plotId, pumpOn: nextPump }),
      });
      if (!ok || !data.ok) {
        showToast(data.message || 'Gagal memperbarui status petak.', 'error');
        return;
      }
      applyDashboardSnapshot(data);
      showToast(nextPump ? `Penyiraman ${target.name} dinyalakan.` : `Penyiraman ${target.name} dimatikan.`);
    } catch {
      showToast('Gagal menyimpan status petak.', 'error');
    }
  }

  async function deletePlotById(plotId) {
    const target = state.plots.find((p) => p.id === plotId);
    if (!target) return;
    if (state.plots.length <= 1) {
      showToast('Minimal harus tersisa 1 petak lahan.', 'error');
      return;
    }
    const okConfirm = await openConfirmModal({
      title: `Hapus ${target.name}?`,
      message: `Petak "${target.name}" (${target.crop}) akan dihapus permanen dari daftar lahan Anda.`,
      confirmLabel: 'Ya, Hapus Petak',
      variant: 'danger',
    });
    if (!okConfirm) return;

    try {
      const { ok, data } = await apiRequest('/api/plots', {
        method: 'DELETE',
        body: JSON.stringify({ id: plotId }),
      });
      if (!ok || !data.ok) {
        showToast(data.message || 'Gagal menghapus petak.', 'error');
        return;
      }
      applyDashboardSnapshot(data);
      showToast(`Petak ${target.name} dihapus.`, 'info');
    } catch {
      showToast('Gagal menghapus petak.', 'error');
    }
  }

  async function handleResetSoil() {
    const okConfirm = await openConfirmModal({
      title: 'Reset Kelembapan Tanah?',
      message: 'Kelembapan seluruh petak akan dikembalikan ke 65% (normal) dan penyiraman yang aktif akan dihentikan.',
      confirmLabel: 'Ya, Reset ke 65%',
      variant: 'primary',
    });
    if (!okConfirm) return;
    rainDelayLogged = false;
    simActiveTicks = 0;
    await persistSettings(
      { resetSoil: true, resetMoistureValue: 65 },
      'Kelembapan semua petak berhasil direset ke 65% (normal).'
    );
  }

  async function handleResetEnergy() {
    if (state.energyKwh <= 0) {
      showToast('Pemakaian listrik sudah 0,0 kWh (Rp 0).', 'info');
      return;
    }
    const okConfirm = await openConfirmModal({
      title: 'Reset Pemakaian Listrik?',
      message: 'Akumulasi pemakaian listrik bulan ini akan dikembalikan menjadi 0,0 kWh (Rp 0).',
      confirmLabel: 'Ya, Reset ke 0 kWh',
      variant: 'warning',
    });
    if (!okConfirm) return;
    await persistSettings(
      { resetEnergy: true },
      'Pemakaian listrik berhasil direset ke 0,0 kWh (Rp 0).'
    );
  }

  function getCurrentWibDateAndHm() {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return {
      dateStr: `${map.year}-${map.month}-${map.day}`,
      hm: `${map.hour}:${map.minute}`,
    };
  }

  async function executeSchedule(schedule, { manualTest = false } = {}) {
    if (!schedule) return;
    if (schedule.skipOnRain && weatherState.loaded && weatherState.shouldSkipRain) {
      state.waterSavedLiters += 120;
      await persistSettings(
        {
          waterSavedLiters: state.waterSavedLiters,
          customLog: {
            title: `Jadwal Ditunda (${schedule.label} - Hujan)`,
            subtitle: `${schedule.plotTarget} • ${schedule.timeWib} WIB • Hemat Air`,
            tag: 'Hemat Air',
            tone: 'amber',
          },
        },
        `Jadwal "${schedule.label}" ditunda otomatis karena cuaca hujan/peluang hujan tinggi.`
      );
      return;
    }

    if (state.tankLevelPct <= 10) {
      showToast('Air tandon menipis! Isi tandon terlebih dahulu sebelum menjalankan jadwal.', 'error');
      return;
    }

    const targetName = String(schedule.plotTarget || 'Semua Petak').trim().toLowerCase();
    const matchedIds =
      targetName === 'semua petak'
        ? state.plots.map((p) => p.id)
        : state.plots.filter((p) => p.name.toLowerCase() === targetName).map((p) => p.id);
    const activeIds = matchedIds.length > 0 ? matchedIds : state.plots.map((p) => p.id);

    const plotUpdates = state.plots.map((p) => ({
      id: p.id,
      moisture: p.moisture,
      pumpOn: activeIds.includes(p.id) ? true : p.pumpOn,
    }));

    await persistSettings(
      {
        plotUpdates,
        customLog: {
          title: `${manualTest ? 'Uji Jadwal Dimulai' : 'Jadwal Siram Dimulai'}: ${schedule.label}`,
          subtitle: `${schedule.plotTarget} • ${schedule.timeWib} WIB (${schedule.durationMin} mnt)`,
          tag: 'Terjadwal',
          tone: 'blue',
        },
      },
      `Jadwal "${schedule.label}" dijalankan untuk ${schedule.plotTarget}.`
    );
  }

  btnResetSoil?.addEventListener('click', handleResetSoil);
  btnResetEnergy?.addEventListener('click', handleResetEnergy);

  btnRefillTank?.addEventListener('click', async () => {
    if (state.tankLevelPct >= 100) {
      showToast('Tandon air sudah 100% penuh.', 'info');
      return;
    }
    await persistSettings({ refillTank: true }, 'Tandon air berhasil diisi hingga 100% penuh.');
  });

  pumpSwitch?.addEventListener('click', async () => {
    const nextPump = !state.isPumpOn;
    if (nextPump && state.tankLevelPct <= 5) {
      showToast('Air tandon habis! Isi tandon terlebih dahulu sebelum menyalakan pompa.', 'error');
      return;
    }
    const nextMode = state.pumpMode === 'otomatis' ? 'manual' : state.pumpMode;
    await persistSettings(
      { isPumpOn: nextPump, pumpMode: nextMode, logAction: 'pump-toggle' },
      nextPump ? 'Pompa utama dinyalakan (Mode Manual).' : 'Pompa utama dimatikan (Mode Manual).'
    );
  });

  modeBtnAuto?.addEventListener('click', async () => {
    if (state.pumpMode === 'otomatis') return;
    rainDelayLogged = false;
    await persistSettings(
      { isPumpOn: false, pumpMode: 'otomatis', logAction: 'mode-change' },
      'Mode pompa diubah ke Otomatis (mengikuti sensor & cuaca).'
    );
  });

  modeBtnManual?.addEventListener('click', async () => {
    if (state.pumpMode === 'manual') return;
    await persistSettings(
      { pumpMode: 'manual', logAction: 'mode-change' },
      'Mode pompa diubah ke Manual.'
    );
  });

  /* =========================================================================
     6. Live Sensor & Auto-Irrigation Simulation Loop (Every 4 Seconds)
     ========================================================================= */
  function startLiveSimulationLoop() {
    setInterval(async () => {
      if (state.plots.length === 0) return;

      let stateChangedLocally = false;
      let needsImmediateDbSync = false;
      let customLog = null;

      const anyPlotWatering = state.plots.some((p) => p.pumpOn);
      const activeWatering = state.isPumpOn || anyPlotWatering;

      if (activeWatering) {
        if (state.tankLevelPct <= 5) {
          state.isPumpOn = false;
          state.plots.forEach((p) => {
            p.pumpOn = false;
          });
          needsImmediateDbSync = true;
          customLog = {
            title: 'Pompa Dihentikan Otomatis (Tandon Hampir Kosong)',
            subtitle: 'Tandon Utama • Pengaman Pompa',
            tag: 'Peringatan',
            tone: 'amber',
          };
          showToast('Tandon hampir kosong! Semua pompa dimatikan otomatis.', 'error');
        } else {
          // Consume water & energy while watering
          const activeCount = state.isPumpOn
            ? Math.max(1, state.plots.length)
            : state.plots.filter((p) => p.pumpOn).length;

          state.waterUsedLiters += activeCount * 6;
          state.energyKwh = Number((state.energyKwh + activeCount * 0.03).toFixed(2));
          if (simActiveTicks % 2 === 0 && state.tankLevelPct > 5) {
            state.tankLevelPct = Math.max(5, state.tankLevelPct - 1);
          }

          // Raise moisture on watered plots
          for (const p of state.plots) {
            if (state.isPumpOn || p.pumpOn) {
              p.moisture = Math.min(95, p.moisture + 1);
              p.updated = 'Baru saja';
              stateChangedLocally = true;

              // Auto-stop individual plot when reaching maxMoistureThreshold in Otomatis mode
              if (state.pumpMode === 'otomatis' && p.pumpOn && p.moisture >= state.maxMoistureThreshold) {
                p.pumpOn = false;
                needsImmediateDbSync = true;
                customLog = {
                  title: `Penyiraman Otomatis Selesai (${p.name})`,
                  subtitle: `Kelembapan mencapai ${p.moisture}% • ${p.crop}`,
                  tag: 'Selesai',
                  tone: 'green',
                };
                showToast(`Penyiraman otomatis ${p.name} selesai (${p.moisture}%).`);
              }
            }
          }
          simActiveTicks += 1;
        }
      }

      // Automatic start / rain-skip logic in Otomatis mode
      if (state.pumpMode === 'otomatis') {
        const dryPlot = state.plots.find(
          (p) => !p.pumpOn && p.moisture < state.minMoistureThreshold
        );
        if (dryPlot) {
          if (weatherState.loaded && weatherState.shouldSkipRain) {
            if (!rainDelayLogged) {
              rainDelayLogged = true;
              state.waterSavedLiters += 120;
              needsImmediateDbSync = true;
              const rainReason =
                weatherState.weatherCode >= 61
                  ? `Sedang ${weatherState.condition}`
                  : `Prediksi Hujan ${weatherState.rainChance}%`;
              customLog = {
                title: `Penyiraman Ditunda (${rainReason})`,
                subtitle: `${dryPlot.name} (${dryPlot.moisture}%) • Hemat Air`,
                tag: 'Hemat Air',
                tone: 'amber',
              };
              showToast(`${rainReason}: penyiraman ${dryPlot.name} ditunda.`, 'info');
            }
          } else if (state.tankLevelPct > 15) {
            dryPlot.pumpOn = true;
            dryPlot.updated = 'Baru saja';
            needsImmediateDbSync = true;
            customLog = {
              title: `Penyiraman Otomatis Dimulai (${dryPlot.name})`,
              subtitle: `Tanah kering ${dryPlot.moisture}% (< ${state.minMoistureThreshold}%)`,
              tag: 'Otomatis',
              tone: 'green',
            };
            showToast(`Tanah ${dryPlot.name} kering (${dryPlot.moisture}%): menyiram otomatis!`);
          }
        }
      }

      // Automatic daily schedule execution when current WIB HH:MM matches an enabled schedule
      if (state.schedules.length > 0) {
        const { dateStr, hm } = getCurrentWibDateAndHm();
        for (const sc of state.schedules) {
          if (!sc.enabled || sc.timeWib !== hm) continue;
          const trigKey = `${dateStr}_${sc.id}_${sc.timeWib}`;
          if (triggeredScheduleKeys.has(trigKey)) continue;
          triggeredScheduleKeys.add(trigKey);
          await executeSchedule(sc, { manualTest: false });
        }
      }

      // Update today's point in local chart history so graph reflects live moisture immediately
      if (stateChangedLocally && state.moistureHistory.length > 0 && state.plots.length > 0) {
        const lastIdx = state.moistureHistory.length - 1;
        state.moistureHistory[lastIdx].seriesA = state.plots[0].moisture;
        if (state.plots[1]) state.moistureHistory[lastIdx].seriesB = state.plots[1].moisture;
      }

      if (stateChangedLocally || needsImmediateDbSync) {
        renderPumpState();
        renderSoilSummaryCard();
        renderTankAndEnergyCards();
        renderPlotsTable();
        renderMoistureChart();
        renderNotifications();
        if (
          currentNav !== 'dashboard' &&
          currentNav !== 'pengaturan-alat' &&
          currentNav !== 'admin' &&
          document.activeElement?.id !== 'report-log-search'
        ) {
          renderSecondaryView(currentNav);
        }
      }

      // Persist to PostgreSQL/SQLite immediately on state transition or every 5 active ticks (~20s)
      if (needsImmediateDbSync || (activeWatering && simActiveTicks > 0 && simActiveTicks % 5 === 0)) {
        await persistSettings(
          {
            isPumpOn: state.isPumpOn,
            pumpMode: state.pumpMode,
            tankLevelPct: state.tankLevelPct,
            waterUsedLiters: state.waterUsedLiters,
            waterSavedLiters: state.waterSavedLiters,
            energyKwh: state.energyKwh,
            plotUpdates: state.plots.map((p) => ({ id: p.id, moisture: p.moisture, pumpOn: p.pumpOn })),
            customLog,
          },
          null
        );
      }
    }, 4000);
  }

  /* =========================================================================
     7. Modal: Tambah / Edit Petak Lahan
     ========================================================================= */
  const modalPlot = document.getElementById('modal-plot');
  const modalPlotTitle = document.getElementById('modal-plot-title');
  const btnOpenAddPlot = document.getElementById('btn-open-add-plot');
  const btnClosePlotModal = document.getElementById('modal-plot-close');
  const btnCancelPlotModal = document.getElementById('modal-plot-cancel');
  const formPlot = document.getElementById('form-plot');
  const plotEditId = document.getElementById('plot-edit-id');
  const plotInputName = document.getElementById('plot-input-name');
  const plotInputCrop = document.getElementById('plot-input-crop');
  const plotInputMoisture = document.getElementById('plot-input-moisture');
  const plotMoistureVal = document.getElementById('plot-moisture-val');
  const plotCropRecBox = document.getElementById('plot-crop-recommendation');
  const plotCropRecTitle = document.getElementById('plot-crop-rec-title');
  const plotCropRecDesc = document.getElementById('plot-crop-rec-desc');
  const btnApplyCropIdeal = document.getElementById('btn-apply-crop-ideal');
  const cropPresetButtons = document.querySelectorAll('[data-crop-preset]');
  let currentCropIdealValue = 65;

  function updatePlotCropRecommendation() {
    const cropVal = plotInputCrop?.value.trim() || '';
    const rec = getCropRecommendation(cropVal);
    if (!rec || !plotCropRecBox) {
      plotCropRecBox?.classList.add('hidden');
      return;
    }
    currentCropIdealValue = rec.ideal;
    if (plotCropRecTitle) {
      plotCropRecTitle.textContent = `${rec.label} — Ideal ${rec.min}%–${rec.max}%`;
    }
    if (plotCropRecDesc) {
      plotCropRecDesc.textContent = rec.tip;
    }
    plotCropRecBox.classList.remove('hidden');

    cropPresetButtons.forEach((btn) => {
      const isActive = btn.getAttribute('data-crop-preset')?.toLowerCase() === cropVal.toLowerCase();
      btn.className = isActive
        ? 'px-2.5 py-1 rounded-full text-[11px] font-bold bg-brand-600 text-white transition-colors'
        : 'px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 hover:bg-brand-100 hover:text-brand-700 text-slate-600 transition-colors';
    });
  }

  function openPlotModal(plot = null) {
    if (!modalPlot) return;
    if (plot) {
      if (modalPlotTitle) modalPlotTitle.textContent = `Edit ${plot.name}`;
      if (plotEditId) plotEditId.value = String(plot.id);
      if (plotInputName) plotInputName.value = plot.name;
      if (plotInputCrop) plotInputCrop.value = plot.crop;
      if (plotInputMoisture) plotInputMoisture.value = String(plot.moisture);
      if (plotMoistureVal) plotMoistureVal.textContent = `${plot.moisture}%`;
    } else {
      if (modalPlotTitle) modalPlotTitle.textContent = 'Tambah Petak Lahan';
      if (plotEditId) plotEditId.value = '';
      if (plotInputName) plotInputName.value = '';
      if (plotInputCrop) plotInputCrop.value = '';
      if (plotInputMoisture) plotInputMoisture.value = '65';
      if (plotMoistureVal) plotMoistureVal.textContent = '65%';
    }
    updatePlotCropRecommendation();
    modalPlot.classList.remove('hidden');
    plotInputName?.focus();
  }

  function closePlotModal() {
    modalPlot?.classList.add('hidden');
  }

  plotInputMoisture?.addEventListener('input', () => {
    if (plotMoistureVal) plotMoistureVal.textContent = `${plotInputMoisture.value}%`;
  });

  plotInputCrop?.addEventListener('input', updatePlotCropRecommendation);

  cropPresetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.getAttribute('data-crop-preset') || '';
      if (plotInputCrop) plotInputCrop.value = preset;
      updatePlotCropRecommendation();
    });
  });

  btnApplyCropIdeal?.addEventListener('click', () => {
    if (plotInputMoisture) plotInputMoisture.value = String(currentCropIdealValue);
    if (plotMoistureVal) plotMoistureVal.textContent = `${currentCropIdealValue}%`;
  });

  btnOpenAddPlot?.addEventListener('click', () => openPlotModal(null));
  btnClosePlotModal?.addEventListener('click', closePlotModal);
  btnCancelPlotModal?.addEventListener('click', closePlotModal);
  modalPlot?.addEventListener('click', (e) => {
    if (e.target === modalPlot) closePlotModal();
  });

  formPlot?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idVal = plotEditId?.value ? Number(plotEditId.value) : null;
    const name = plotInputName?.value.trim() || '';
    const crop = plotInputCrop?.value.trim() || '';
    const moisture = Number(plotInputMoisture?.value || 65);

    if (!name || !crop) {
      showToast('Nama Petak dan Jenis Tanaman wajib diisi.', 'error');
      return;
    }

    try {
      const { ok, data } = await apiRequest('/api/plots', {
        method: idVal ? 'PATCH' : 'POST',
        body: JSON.stringify(idVal ? { id: idVal, name, crop, moisture } : { name, crop, moisture }),
      });

      if (!ok || !data.ok) {
        showToast(data.message || 'Gagal menyimpan petak lahan.', 'error');
        return;
      }

      applyDashboardSnapshot(data);
      closePlotModal();
      showToast(idVal ? `Petak ${name} diperbarui.` : `Petak ${name} ditambahkan ke database.`);
    } catch {
      showToast('Gagal terhubung ke server saat menyimpan petak.', 'error');
    }
  });

  /* =========================================================================
     8. Modal: Pilih Lokasi Lahan (Open-Meteo Geocoding)
     ========================================================================= */
  const modalLocation = document.getElementById('modal-location');
  const btnOpenLocationModal = document.getElementById('btn-open-location-modal');
  const btnCloseLocationModal = document.getElementById('modal-location-close');
  const formLocationSearch = document.getElementById('form-location-search');
  const locationSearchInput = document.getElementById('location-search-input');
  const locationResultsEl = document.getElementById('location-results');

  function openLocationModal() {
    if (!modalLocation) return;
    modalLocation.classList.remove('hidden');
    if (locationSearchInput) {
      locationSearchInput.value = '';
      locationSearchInput.focus();
    }
  }

  function closeLocationModal() {
    modalLocation?.classList.add('hidden');
  }

  btnOpenLocationModal?.addEventListener('click', openLocationModal);
  btnCloseLocationModal?.addEventListener('click', closeLocationModal);
  modalLocation?.addEventListener('click', (e) => {
    if (e.target === modalLocation) closeLocationModal();
  });

  formLocationSearch?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const query = locationSearchInput?.value.trim() || '';
    if (!query || !locationResultsEl) return;

    locationResultsEl.innerHTML =
      '<p class="text-xs text-slate-500 text-center py-4">Mencari lokasi...</p>';

    try {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=id&format=json`;
      const res = await fetch(geoUrl);
      const data = await res.json();
      const results = Array.isArray(data.results) ? data.results : [];

      if (results.length === 0) {
        locationResultsEl.innerHTML =
          '<p class="text-xs text-rose-600 text-center py-4">Lokasi tidak ditemukan. Coba nama kota atau kabupaten lain.</p>';
        return;
      }

      locationResultsEl.innerHTML = results
        .map((item, idx) => {
          const region = [item.admin1, item.country].filter(Boolean).join(', ');
          const displayLabel = item.admin1 ? `${item.name}, ${item.admin1}` : item.name;
          return `
            <button type="button" data-pick-location="${idx}" class="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-brand-500 hover:bg-brand-50/50 transition-colors flex items-center justify-between gap-2">
              <div>
                <p class="font-bold text-slate-900 text-xs">${escapeHtml(displayLabel)}</p>
                <p class="text-[11px] text-slate-500">${escapeHtml(region)}</p>
              </div>
              <span class="text-[11px] font-bold text-brand-700">Pilih</span>
            </button>
          `;
        })
        .join('');

      locationResultsEl.querySelectorAll('[data-pick-location]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const chosen = results[Number(btn.getAttribute('data-pick-location'))];
          if (!chosen) return;
          const label = chosen.admin1 ? `${chosen.name}, ${chosen.admin1}` : chosen.name;
          const saved = await persistSettings(
            {
              locationName: label,
              latitude: chosen.latitude,
              longitude: chosen.longitude,
              logAction: 'location-change',
            },
            `Lokasi cuaca diubah ke ${label}.`
          );
          if (saved) {
            closeLocationModal();
            rainDelayLogged = false;
            fetchLiveWeather();
          }
        });
      });
    } catch {
      locationResultsEl.innerHTML =
        '<p class="text-xs text-rose-600 text-center py-4">Gagal mencari lokasi. Periksa koneksi internet.</p>';
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (modalConfirm && !modalConfirm.classList.contains('hidden')) closeConfirmModal(false);
      if (sidebar?.classList.contains('is-open')) setSidebarOpen(false);
      if (modalPlot && !modalPlot.classList.contains('hidden')) closePlotModal();
      if (modalLocation && !modalLocation.classList.contains('hidden')) closeLocationModal();
    }
  });

  /* =========================================================================
     9. Dynamic Dual-Line SVG Chart (Real 14-Day DB History + Plot Picker)
     ========================================================================= */
  const chartSvg = document.getElementById('moisture-chart-svg');
  const chartContainer = document.getElementById('moisture-chart-container');
  const chartTooltip = document.getElementById('chart-tooltip');
  const tooltipDay = document.getElementById('tooltip-day');
  const tooltipUtara = document.getElementById('tooltip-utara');
  const tooltipSelatan = document.getElementById('tooltip-selatan');
  const tooltipLabelA = document.getElementById('tooltip-label-a');
  const tooltipLabelB = document.getElementById('tooltip-label-b');
  const chartLegendA = document.getElementById('chart-legend-a');
  const chartLegendB = document.getElementById('chart-legend-b');
  const chartPlotASelect = document.getElementById('chart-plot-a-select');
  const chartPlotBSelect = document.getElementById('chart-plot-b-select');
  const chartRangeSelect = document.getElementById('chart-range-select');

  let activeChartRange = 'this-week';
  let activePointIndex = 6; // Highlight today by default
  let selectedPlotAId = null;
  let selectedPlotBId = null;

  function syncChartPlotSelectors() {
    if (!state.plots.length) return;
    const plotIds = state.plots.map((p) => Number(p.id));
    if (!plotIds.includes(Number(selectedPlotAId))) {
      selectedPlotAId = plotIds[0];
    }
    if (!plotIds.includes(Number(selectedPlotBId))) {
      selectedPlotBId = plotIds.length > 1 ? plotIds[1] : plotIds[0];
    }

    const optionsHtml = state.plots
      .map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`)
      .join('');
    if (chartPlotASelect) {
      chartPlotASelect.innerHTML = optionsHtml;
      chartPlotASelect.value = String(selectedPlotAId);
    }
    if (chartPlotBSelect) {
      chartPlotBSelect.innerHTML = optionsHtml;
      chartPlotBSelect.value = String(selectedPlotBId);
    }
  }

  chartPlotASelect?.addEventListener('change', (e) => {
    selectedPlotAId = Number(e.target.value);
    renderMoistureChart();
  });
  chartPlotBSelect?.addEventListener('change', (e) => {
    selectedPlotBId = Number(e.target.value);
    renderMoistureChart();
  });

  function formatChartDay(dateStr) {
    const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const [y, m, d] = String(dateStr).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return {
      short: days[dt.getDay()] || '---',
      full: `${days[dt.getDay()]}, ${d} ${months[m - 1] || ''}`,
    };
  }

  function derivePlotPointValue(plot, plotIdx, item, dayIdx, totalDays, fallbackKey) {
    const baseVal = Number(item[fallbackKey] ?? 65);
    const isTodayPoint = activeChartRange === 'this-week' && dayIdx === totalDays - 1;
    if (!plot) return baseVal;
    if (isTodayPoint) return Number(plot.moisture ?? baseVal);
    if (plotIdx === 0) return Number(item.seriesA ?? baseVal);
    if (plotIdx === 1) return Number(item.seriesB ?? baseVal);
    // For 3rd+ plots, anchor smoothly to the plot's current moisture with deterministic daily variation
    const currentHistRef = Number(state.moistureHistory[state.moistureHistory.length - 1]?.seriesA ?? 65);
    const delta = Number(plot.moisture ?? 65) - currentHistRef;
    const wave = (((plot.id * 7 + dayIdx * 5) % 9) - 4);
    return Math.max(15, Math.min(95, Math.round(Number(item.seriesA ?? baseVal) + delta + wave)));
  }

  function getActiveChartPoints() {
    syncChartPlotSelectors();
    const plotAIdx = Math.max(0, state.plots.findIndex((p) => Number(p.id) === Number(selectedPlotAId)));
    const plotBIdx = Math.max(0, state.plots.findIndex((p) => Number(p.id) === Number(selectedPlotBId)));
    const plotA = state.plots[plotAIdx] || state.plots[0] || null;
    const plotB = state.plots[plotBIdx] || state.plots[1] || plotA;

    const hist = state.moistureHistory;
    const slice = hist.length >= 14
      ? activeChartRange === 'last-week'
        ? hist.slice(0, 7)
        : hist.slice(-7)
      : hist;

    if (slice.length > 0) {
      return slice.map((item, idx) => {
        const f = formatChartDay(item.dayDate);
        return {
          day: f.short,
          fullDay: f.full,
          utara: derivePlotPointValue(plotA, plotAIdx, item, idx, slice.length, 'seriesA'),
          selatan: derivePlotPointValue(plotB, plotBIdx, item, idx, slice.length, 'seriesB'),
        };
      });
    }
    return [
      { day: 'Sen', fullDay: 'Sen', utara: 58, selatan: 49 },
      { day: 'Sel', fullDay: 'Sel', utara: 69, selatan: 57 },
      { day: 'Rab', fullDay: 'Rab', utara: 60, selatan: 50 },
      { day: 'Kam', fullDay: 'Kam', utara: 68, selatan: 54 },
      { day: 'Jum', fullDay: 'Jum', utara: 63, selatan: 51 },
      { day: 'Sab', fullDay: 'Sab', utara: 69, selatan: 56 },
      { day: 'Min', fullDay: 'Min', utara: 75, selatan: 68 },
    ];
  }

  function buildSmoothPath(points) {
    if (points.length === 0) return '';
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i - 1] || points[i];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2] || p2;

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;

      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  }

  function renderMoistureChart() {
    if (!chartSvg) return;
    const data = getActiveChartPoints();
    if (activePointIndex >= data.length) activePointIndex = data.length - 1;

    const plotA = state.plots.find((p) => Number(p.id) === Number(selectedPlotAId)) || state.plots[0];
    const plotB = state.plots.find((p) => Number(p.id) === Number(selectedPlotBId)) || state.plots[1] || plotA;
    const plotAName = plotA?.name || 'Petak Utara';
    const plotBName = plotB?.name || 'Petak Selatan';
    if (chartLegendA) chartLegendA.textContent = plotAName;
    if (chartLegendB) chartLegendB.textContent = plotBName;
    if (tooltipLabelA) tooltipLabelA.textContent = plotAName;
    if (tooltipLabelB) tooltipLabelB.textContent = plotBName;

    const measuredWidth = chartContainer?.clientWidth || 700;
    const width = Math.max(320, measuredWidth);
    const height = 240;
    chartSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const padLeft = 44;
    const padRight = 22;
    const padTop = 24;
    const padBottom = 32;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const minY = 20;
    const maxY = 100;
    const valToY = (val) => padTop + plotH - ((Math.max(minY, Math.min(maxY, val)) - minY) / (maxY - minY)) * plotH;
    const idxToX = (i) => padLeft + (data.length > 1 ? (i / (data.length - 1)) * plotW : plotW / 2);

    const utaraPts = data.map((d, i) => ({ x: idxToX(i), y: valToY(d.utara) }));
    const selatanPts = data.map((d, i) => ({ x: idxToX(i), y: valToY(d.selatan) }));

    const utaraPath = buildSmoothPath(utaraPts);
    const selatanPath = buildSmoothPath(selatanPts);
    const bottomY = padTop + plotH;

    const utaraArea = `${utaraPath} L ${utaraPts[utaraPts.length - 1].x} ${bottomY} L ${utaraPts[0].x} ${bottomY} Z`;
    const selatanArea = `${selatanPath} L ${selatanPts[selatanPts.length - 1].x} ${bottomY} L ${selatanPts[0].x} ${bottomY} Z`;

    const yTicks = [20, 40, 60, 80, 100];
    const gridLinesSvg = yTicks
      .map((tick) => {
        const y = valToY(tick).toFixed(1);
        return `
          <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="#EEF2EF" stroke-width="1" />
          <text x="${padLeft - 10}" y="${Number(y) + 4}" text-anchor="end" fill="#64748B" font-size="11.5" font-weight="500">${tick}%</text>
        `;
      })
      .join('');

    const xLabelsSvg = data
      .map((d, i) => {
        const x = idxToX(i).toFixed(1);
        const isActive = i === activePointIndex;
        return `<text x="${x}" y="${height - 8}" text-anchor="middle" fill="${isActive ? '#16803C' : '#64748B'}" font-size="12" font-weight="${isActive ? '700' : '500'}">${d.day}</text>`;
      })
      .join('');

    const activeX = idxToX(activePointIndex).toFixed(1);

    const pointsSvg = data
      .map((d, i) => {
        const u = utaraPts[i];
        const s = selatanPts[i];
        const isActive = i === activePointIndex;
        return `
          <circle class="chart-dot" cx="${u.x.toFixed(1)}" cy="${u.y.toFixed(1)}" r="${isActive ? 5.5 : 4}" fill="#1B6B3A" stroke="#FFFFFF" stroke-width="${isActive ? 2.5 : 2}" />
          <circle class="chart-dot" cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="${isActive ? 5.5 : 4}" fill="#84CC4A" stroke="#FFFFFF" stroke-width="${isActive ? 2.5 : 2}" />
          <rect class="chart-point-hit" data-index="${i}" x="${(u.x - plotW / 14).toFixed(1)}" y="${padTop}" width="${(plotW / 7).toFixed(1)}" height="${plotH + 24}" fill="transparent" />
        `;
      })
      .join('');

    chartSvg.innerHTML = `
      <defs>
        <linearGradient id="gradUtara" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#1B6B3A" stop-opacity="0.16" />
          <stop offset="100%" stop-color="#1B6B3A" stop-opacity="0.0" />
        </linearGradient>
        <linearGradient id="gradSelatan" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#84CC4A" stop-opacity="0.18" />
          <stop offset="100%" stop-color="#84CC4A" stop-opacity="0.0" />
        </linearGradient>
      </defs>
      ${gridLinesSvg}
      <line x1="${activeX}" y1="${padTop}" x2="${activeX}" y2="${bottomY}" stroke="#CBD5E1" stroke-width="1.2" stroke-dasharray="4 4" />
      <path d="${utaraArea}" fill="url(#gradUtara)" />
      <path d="${selatanArea}" fill="url(#gradSelatan)" />
      <path d="${selatanPath}" fill="none" stroke="#84CC4A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="${utaraPath}" fill="none" stroke="#1B6B3A" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
      ${xLabelsSvg}
      ${pointsSvg}
    `;

    chartSvg.querySelectorAll('.chart-point-hit').forEach((rect) => {
      const idx = Number(rect.getAttribute('data-index'));
      rect.addEventListener('mouseenter', () => {
        activePointIndex = idx;
        renderMoistureChart();
      });
      rect.addEventListener('click', () => {
        activePointIndex = idx;
        renderMoistureChart();
      });
    });

    const activeData = data[activePointIndex];
    if (chartTooltip && tooltipDay && tooltipUtara && tooltipSelatan && chartContainer) {
      tooltipDay.textContent = activeData.fullDay;
      tooltipUtara.textContent = `${activeData.utara}%`;
      tooltipSelatan.textContent = `${activeData.selatan}%`;

      const xPct = (idxToX(activePointIndex) / width) * 100;
      const clampedPct = Math.max(18, Math.min(82, xPct));
      chartTooltip.style.left = `${clampedPct}%`;
    }
  }

  chartRangeSelect?.addEventListener('change', (e) => {
    activeChartRange = e.target.value;
    activePointIndex = 6;
    renderMoistureChart();
  });

  if (chartContainer && typeof ResizeObserver !== 'undefined') {
    let lastChartWidth = chartContainer.clientWidth;
    const chartResizeObserver = new ResizeObserver(() => {
      if (chartContainer.clientWidth && chartContainer.clientWidth !== lastChartWidth) {
        lastChartWidth = chartContainer.clientWidth;
        renderMoistureChart();
      }
    });
    chartResizeObserver.observe(chartContainer);
  }

  /* =========================================================================
     10. Notification Bell Popover
     ========================================================================= */
  const notifBtn = document.getElementById('notif-btn');
  const notifPopover = document.getElementById('notif-popover');
  const notifClearBtn = document.getElementById('notif-clear-btn');

  notifBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = notifPopover?.classList.contains('hidden');
    notifPopover?.classList.toggle('hidden', !isHidden);
    notifBtn.setAttribute('aria-expanded', String(isHidden));
  });

  notifClearBtn?.addEventListener('click', () => {
    notificationsRead = true;
    notifDot?.classList.add('hidden');
    notifPopover?.classList.add('hidden');
    showToast('Semua pemberitahuan ditandai sudah dibaca.', 'info');
  });

  document.addEventListener('click', (e) => {
    if (
      notifPopover &&
      !notifPopover.classList.contains('hidden') &&
      !notifPopover.contains(e.target) &&
      !notifBtn?.contains(e.target)
    ) {
      notifPopover.classList.add('hidden');
      notifBtn?.setAttribute('aria-expanded', 'false');
    }
  });

  /* =========================================================================
     11. Real Data CSV Export ("Unduh Laporan")
     ========================================================================= */
  const btnDownloadReport = document.getElementById('btn-download-report');

  function downloadCsvReport() {
    const todayStr = new Date().toLocaleDateString('id-ID');
    const pumpStatusStr = `${state.isPumpOn ? 'NYALA' : 'MATI'} (${state.pumpMode === 'otomatis' ? 'Otomatis' : 'Manual'})`;
    const tankLiters = Math.round((state.tankLevelPct / 100) * state.tankCapacityLiters);
    const estCost = Math.round(state.energyKwh * state.tariffPerKwh);

    const rows = [
      ['Laporan Harian AgroCare', `Tanggal: ${todayStr}`, `Pemilik: ${activeUser.fullName}`],
      ['Kebun / Lahan', activeUser.farmName || 'Pemilik Lahan', `Lokasi Cuaca: ${state.locationName}`],
      [],
      ['Ringkasan Sistem', 'Nilai', 'Keterangan'],
      ['Kondisi Tanah', cardSoilValue?.textContent || 'Lembap', cardSoilSubtext?.textContent || ''],
      ['Sisa Air Tandon', `${state.tankLevelPct}% (${tankLiters} Liter)`, `Kapasitas ${state.tankCapacityLiters} L`],
      ['Air Digunakan', `${state.waterUsedLiters} Liter`, `Air Dihemat: ${state.waterSavedLiters} Liter`],
      ['Pemakaian Listrik', `${state.energyKwh} kWh (${formatRupiah(estCost)})`, `Tarif ${formatRupiah(state.tariffPerKwh)}/kWh`],
      ['Status Pompa Utama', pumpStatusStr, `Batas Otomatis: ${state.minMoistureThreshold}% - ${state.maxMoistureThreshold}%`],
      ['Cuaca Saat Ini', `${weatherState.temp}°C ${weatherState.condition}`, `Peluang Hujan: ${weatherState.rainChance}%`],
      [],
      ['Nama Petak', 'Tanaman', 'Kelembapan', 'Status Pompa', 'Update Terakhir'],
      ...state.plots.map((p) => [
        p.name,
        p.crop,
        `${p.moisture}%`,
        p.pumpOn ? 'Menyiram (ON)' : 'Mati (Cukup Air)',
        p.updated,
      ]),
      [],
      ['Jadwal Penyiraman', 'Target Petak', 'Jam (WIB)', 'Durasi', 'Status'],
      ...state.schedules.map((sc) => [
        sc.label,
        sc.plotTarget,
        `${sc.timeWib} WIB`,
        `${sc.durationMin} menit`,
        sc.enabled ? 'Aktif' : 'Nonaktif',
      ]),
      [],
      ['Riwayat Aktivitas', 'Detail', 'Status'],
      ...state.activities.map((a) => [a.title, a.subtitle, a.tag]),
    ];

    const csvContent = rows
      .map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const safeFileName =
      activeUser.fullName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Pengguna';
    const link = document.createElement('a');
    link.href = url;
    link.download = `Laporan_AgroCare_${safeFileName}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast('Laporan lengkap berhasil diunduh (CSV).');
  }

  btnDownloadReport?.addEventListener('click', downloadCsvReport);

  /* =========================================================================
     12. Sidebar Navigation & Full-Featured Sub-views
     ========================================================================= */
  const navLinks = document.querySelectorAll('[data-nav]');
  const jumpLinks = document.querySelectorAll('[data-jump-nav]');
  const viewDashboard = document.getElementById('view-dashboard');
  const viewSecondary = document.getElementById('view-secondary');
  const secondaryTitle = document.getElementById('secondary-title');
  const secondarySubtitle = document.getElementById('secondary-subtitle');
  const secondaryBody = document.getElementById('secondary-body');
  const btnBackDashboard = document.getElementById('btn-back-dashboard');

  let currentNav = 'dashboard';

  const secondaryMeta = {
    'petak-lahan': {
      title: 'Daftar Petak Lahan',
      subtitle: 'Tambah, ubah, atau nyalakan penyiraman per petak secara langsung.',
    },
    cuaca: {
      title: 'Prakiraan Cuaca Lahan',
      subtitle: 'Informasi cuaca lokal otomatis menyesuaikan lokasi lahan Anda.',
    },
    'kontrol-penyiraman': {
      title: 'Jadwal & Kontrol Penyiraman',
      subtitle: 'Atur mode pompa, batas kelembapan, simulasi otomatis, dan jadwal siram harian.',
    },
    laporan: {
      title: 'Laporan & Riwayat Lengkap',
      subtitle: 'Data pemakaian air, biaya listrik aktual, dan riwayat lengkap dari database.',
    },
    'pengaturan-alat': {
      title: 'Pengaturan Akun & Lahan',
      subtitle: 'Ubah profil, nama kebun, kata sandi, dan lokasi prakiraan cuaca.',
    },
    bantuan: {
      title: 'Bantuan Penggunaan',
      subtitle: 'Panduan singkat memakai aplikasi AgroCare.',
    },
    admin: {
      title: 'Panel Admin — Pengguna Terdaftar',
      subtitle: 'Pantau seluruh akun yang mendaftar, status verifikasi OTP, peran Admin, dan kelola pengguna.',
    },
  };

  const adminState = {
    users: [],
    stats: { totalUsers: 0, verifiedUsers: 0, unverifiedUsers: 0, adminCount: 0 },
    search: '',
    filter: 'all',
    loading: false,
    error: '',
    loadedOnce: false,
  };

  function formatAdminDate(raw) {
    if (!raw) return '-';
    const normalized = String(raw).includes('T') ? String(raw) : String(raw).replace(' ', 'T');
    const dt = new Date(normalized);
    if (Number.isNaN(dt.getTime())) return String(raw);
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  }

  function getFilteredAdminUsers() {
    const q = adminState.search.trim().toLowerCase();
    return adminState.users.filter((u) => {
      if (adminState.filter === 'verified' && !u.emailVerified) return false;
      if (adminState.filter === 'unverified' && u.emailVerified) return false;
      if (adminState.filter === 'admin' && u.role !== 'admin') return false;
      if (!q) return true;
      const hay = [
        u.fullName,
        u.email,
        u.username,
        u.whatsapp,
        u.farmName,
        u.locationName,
        u.role,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }

  async function loadAdminUsers({ silent = false } = {}) {
    if (activeUser.role !== 'admin') return;
    adminState.loading = true;
    adminState.error = '';
    if (currentNav === 'admin' && !silent) renderSecondaryView('admin');

    try {
      const { ok, status, data } = await apiRequest('/api/users');
      if (!ok || !data.ok) {
        adminState.error =
          status === 403
            ? 'Akses ditolak. Akun Anda bukan Admin.'
            : data.message || 'Gagal memuat daftar pengguna.';
      } else {
        adminState.users = Array.isArray(data.users) ? data.users : [];
        adminState.stats = data.stats || {
          totalUsers: adminState.users.length,
          verifiedUsers: adminState.users.filter((u) => u.emailVerified).length,
          unverifiedUsers: adminState.users.filter((u) => !u.emailVerified).length,
          adminCount: adminState.users.filter((u) => u.role === 'admin').length,
        };
        adminState.loadedOnce = true;
      }
    } catch (err) {
      if (err.message !== 'Unauthorized') {
        adminState.error = 'Gagal terhubung ke server saat memuat daftar pengguna.';
      }
    } finally {
      adminState.loading = false;
      if (currentNav === 'admin') renderSecondaryView('admin');
    }
  }

  async function updateAdminUser(userId, payload) {
    try {
      const { ok, data } = await apiRequest('/api/users', {
        method: 'PATCH',
        body: JSON.stringify({ id: userId, ...payload }),
      });
      if (!ok || !data.ok) {
        showToast(data.message || 'Gagal memperbarui pengguna.', 'error');
        return;
      }
      adminState.users = Array.isArray(data.users) ? data.users : adminState.users;
      if (data.stats) adminState.stats = data.stats;
      showToast(data.message || 'Data pengguna diperbarui.');
      if (currentNav === 'admin') renderSecondaryView('admin');
    } catch {
      showToast('Koneksi server terganggu saat memperbarui pengguna.', 'error');
    }
  }

  async function deleteAdminUser(userId, fullName) {
    const okConfirm = await openConfirmModal({
      title: `Hapus Akun ${fullName}?`,
      message: `Akun "${fullName}" beserta seluruh petak lahan, jadwal, dan riwayat aktivitasnya akan dihapus permanen.`,
      confirmLabel: 'Ya, Hapus Akun',
      variant: 'danger',
    });
    if (!okConfirm) {
      return;
    }
    try {
      const { ok, data } = await apiRequest('/api/users', {
        method: 'DELETE',
        body: JSON.stringify({ id: userId }),
      });
      if (!ok || !data.ok) {
        showToast(data.message || 'Gagal menghapus pengguna.', 'error');
        return;
      }
      adminState.users = Array.isArray(data.users) ? data.users : adminState.users;
      if (data.stats) adminState.stats = data.stats;
      showToast(data.message || `Akun ${fullName} dihapus.`, 'info');
      if (currentNav === 'admin') renderSecondaryView('admin');
    } catch {
      showToast('Koneksi server terganggu saat menghapus pengguna.', 'error');
    }
  }

  function downloadAdminUsersCsv() {
    const filtered = getFilteredAdminUsers();
    const rows = [
      ['ID', 'Nama Lengkap', 'Peran', 'Email', 'Username', 'WhatsApp', 'Nama Kebun', 'Lokasi Cuaca', 'Status Email', 'Jumlah Petak', 'Jumlah Log', 'Tanggal Daftar'],
      ...filtered.map((u) => [
        u.id,
        u.fullName,
        u.role === 'admin' ? 'Admin' : 'Pengguna',
        u.email || '-',
        u.username,
        u.whatsapp || '-',
        u.farmName,
        u.locationName || '-',
        u.emailVerified ? 'Terverifikasi' : 'Belum Verifikasi',
        u.plotCount,
        u.activityCount,
        formatAdminDate(u.createdAt),
      ]),
    ];

    const csvContent = rows
      .map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Daftar_Pengguna_AgroCare_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Data ${filtered.length} pengguna berhasil diunduh (CSV).`);
  }

  function buildAdminRowsHtml(usersList) {
    if (adminState.loading && !adminState.loadedOnce) {
      return `
        <tr>
          <td colspan="7" class="py-10 text-center text-xs text-slate-500">
            Memuat daftar pengguna terdaftar dari database...
          </td>
        </tr>
      `;
    }
    if (adminState.error) {
      return `
        <tr>
          <td colspan="7" class="py-10 text-center text-xs font-semibold text-rose-600">
            ${escapeHtml(adminState.error)}
          </td>
        </tr>
      `;
    }
    if (usersList.length === 0) {
      return `
        <tr>
          <td colspan="7" class="py-10 text-center text-xs text-slate-500">
            Tidak ada pengguna yang cocok dengan pencarian/filter saat ini.
          </td>
        </tr>
      `;
    }

    const avatarPalette = [
      'bg-[#E8F5E9] text-brand-700',
      'bg-[#E0F2FE] text-sky-700',
      'bg-[#FEF3C7] text-amber-700',
      'bg-[#EDE9FE] text-purple-700',
    ];

    return usersList
      .map((u, idx) => {
        const isSelf = Number(u.id) === Number(activeUser.id);
        const isAdmin = u.role === 'admin';
        const avatarCls = avatarPalette[idx % avatarPalette.length];
        const roleBadge = isAdmin
          ? '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#EDE9FE] text-purple-700">Admin</span>'
          : '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-slate-100 text-slate-600">Pengguna</span>';
        const statusBadge = u.emailVerified
          ? '<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#E8F5E9] text-brand-700"><span class="w-1.5 h-1.5 rounded-full bg-brand-600"></span>Terverifikasi</span>'
          : '<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#FEF3C7] text-amber-700"><span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>Belum Verif</span>';

        const actionsHtml = isSelf
          ? '<span class="inline-flex px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-500">Akun Anda</span>'
          : `
            <div class="inline-flex flex-wrap items-center justify-end gap-1.5">
              ${
                !u.emailVerified
                  ? `<button type="button" data-admin-verify="${u.id}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-brand-50 text-brand-700 hover:bg-brand-100 transition-colors">Verifikasi</button>`
                  : ''
              }
              <button type="button" data-admin-role="${u.id}" data-next-role="${isAdmin ? 'user' : 'admin'}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                isAdmin
                  ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  : 'bg-[#EDE9FE] text-purple-700 hover:bg-purple-200/80'
              } transition-colors">
                ${isAdmin ? 'Cabut Admin' : 'Jadikan Admin'}
              </button>
              <button type="button" data-admin-delete="${u.id}" data-user-name="${escapeHtml(u.fullName)}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-600 hover:bg-rose-50 transition-colors">
                Hapus
              </button>
            </div>
          `;

        return `
          <tr class="border-b border-slate-100 last:border-0 hover:bg-slate-50/70 transition-colors">
            <td class="py-3.5 pr-4">
              <div class="flex items-center gap-3">
                <span class="w-9 h-9 rounded-full ${avatarCls} text-xs font-extrabold flex items-center justify-center flex-shrink-0">
                  ${escapeHtml(getInitials(u.fullName))}
                </span>
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <p class="font-bold text-slate-900 truncate">${escapeHtml(u.fullName)}</p>
                    ${roleBadge}
                  </div>
                  <p class="text-[11px] text-slate-400">ID #${u.id}</p>
                </div>
              </div>
            </td>
            <td class="py-3.5 px-3">
              <p class="font-semibold text-slate-800">${escapeHtml(u.email || '-')}</p>
              <p class="text-[11.5px] text-slate-500">@${escapeHtml(u.username)}${u.whatsapp ? ` • ${escapeHtml(u.whatsapp)}` : ''}</p>
            </td>
            <td class="py-3.5 px-3">
              <p class="font-semibold text-slate-800">${escapeHtml(u.farmName)}</p>
              <p class="text-[11.5px] text-slate-500">${escapeHtml(u.locationName || '-')}</p>
            </td>
            <td class="py-3.5 px-3">${statusBadge}</td>
            <td class="py-3.5 px-3 text-slate-600 font-medium">
              <span>${u.plotCount} petak</span>
              <span class="text-slate-300 mx-1">•</span>
              <span>${u.activityCount} log</span>
            </td>
            <td class="py-3.5 px-3 text-slate-500 text-[12px] whitespace-nowrap">${escapeHtml(formatAdminDate(u.createdAt))}</td>
            <td class="py-3.5 pl-3 text-right whitespace-nowrap">${actionsHtml}</td>
          </tr>
        `;
      })
      .join('');
  }

  function bindAdminRowActions(container) {
    if (!container) return;
    container.querySelectorAll('[data-admin-verify]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-admin-verify'));
        updateAdminUser(id, { emailVerified: true });
      });
    });
    container.querySelectorAll('[data-admin-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-admin-role'));
        const nextRole = btn.getAttribute('data-next-role');
        updateAdminUser(id, { role: nextRole });
      });
    });
    container.querySelectorAll('[data-admin-delete]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.getAttribute('data-admin-delete'));
        const name = btn.getAttribute('data-user-name') || 'pengguna ini';
        deleteAdminUser(id, name);
      });
    });
  }

  function updateAdminTableOnly() {
    const tbody = document.getElementById('admin-users-tbody');
    const countLabel = document.getElementById('admin-users-count');
    const filtered = getFilteredAdminUsers();
    if (tbody) {
      tbody.innerHTML = buildAdminRowsHtml(filtered);
      bindAdminRowActions(tbody);
    }
    if (countLabel) {
      countLabel.textContent = `Menampilkan ${filtered.length} dari ${adminState.users.length} akun terdaftar`;
    }
  }

  function renderSecondaryView(section) {
    if (!secondaryBody || !secondaryTitle || !secondarySubtitle) return;
    const meta = secondaryMeta[section];
    if (!meta) return;

    secondaryTitle.textContent = meta.title;
    secondarySubtitle.textContent = meta.subtitle;

    if (section === 'petak-lahan') {
      const cardsHtml = state.plots
        .map((plot) => {
          const badge = getCropMoistureBadge(plot.crop, plot.moisture);
          return `
          <div class="bg-white rounded-2xl border border-[#EEF2EF] p-5 shadow-sm flex flex-col justify-between gap-4">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-3 min-w-0">
                <span class="w-10 h-10 rounded-full bg-brand-100 text-brand-700 font-bold text-sm flex items-center justify-center flex-shrink-0">${escapeHtml(plot.code)}</span>
                <div class="min-w-0">
                  <h3 class="font-bold text-slate-900 truncate">${escapeHtml(plot.name)}</h3>
                  <p class="text-xs text-slate-500 truncate">${escapeHtml(plot.crop)} • Ideal ${badge.range}</p>
                </div>
              </div>
              <span class="px-2.5 py-1 rounded-full text-xs font-semibold flex-shrink-0 ${plot.pumpOn ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-600'}">
                ${plot.pumpOn ? 'Menyiram (ON)' : 'Mati (Cukup Air)'}
              </span>
            </div>
            <div class="p-3.5 rounded-xl bg-[#F6F8F7] flex items-center justify-between gap-2">
              <div>
                <span class="text-xs font-medium text-slate-600 block">Kelembapan Tanah</span>
                <span class="inline-flex mt-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold ${badge.cls}">${badge.text} (Target ${badge.range})</span>
              </div>
              <span class="text-xl font-extrabold ${badge.textCls}">${plot.moisture}%</span>
            </div>
            <div class="flex gap-2">
              <button type="button" data-toggle-plot="${plot.id}" class="flex-1 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
            plot.pumpOn
              ? 'bg-slate-100 hover:bg-slate-200 text-slate-800'
              : 'bg-brand-600 hover:bg-brand-700 text-white'
          }">
                ${plot.pumpOn ? 'Matikan' : 'Siram Petak'}
              </button>
              <button type="button" data-sub-edit-plot="${plot.id}" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50">
                Edit
              </button>
              <button type="button" data-sub-delete-plot="${plot.id}" class="px-3 py-2.5 rounded-xl border border-rose-200 text-xs font-bold text-rose-600 hover:bg-rose-50">
                Hapus
              </button>
            </div>
          </div>
        `;
        })
        .join('');

      secondaryBody.innerHTML = `
        <div class="md:col-span-2 lg:col-span-3 flex items-center justify-between bg-white rounded-2xl border border-[#EEF2EF] p-4">
          <p class="text-sm font-medium text-slate-600">Total petak aktif: <strong class="text-slate-900">${state.plots.length} Petak</strong></p>
          <button type="button" id="sub-add-plot-btn" class="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold">+ Tambah Petak</button>
        </div>
        ${cardsHtml}
      `;

      document.getElementById('sub-add-plot-btn')?.addEventListener('click', () => openPlotModal(null));
      secondaryBody.querySelectorAll('[data-toggle-plot]').forEach((btn) => {
        btn.addEventListener('click', () => togglePlotPump(Number(btn.getAttribute('data-toggle-plot'))));
      });
      secondaryBody.querySelectorAll('[data-sub-edit-plot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const plot = state.plots.find((p) => p.id === Number(btn.getAttribute('data-sub-edit-plot')));
          if (plot) openPlotModal(plot);
        });
      });
      secondaryBody.querySelectorAll('[data-sub-delete-plot]').forEach((btn) => {
        btn.addEventListener('click', () => deletePlotById(Number(btn.getAttribute('data-sub-delete-plot'))));
      });
    } else if (section === 'kontrol-penyiraman') {
      const isOn = state.isPumpOn;
      const isAuto = state.pumpMode === 'otomatis';
      const plotOptions = ['Semua Petak', ...state.plots.map((p) => p.name)]
        .map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`)
        .join('');

      const schedulesHtml = state.schedules.length
        ? state.schedules
            .map(
              (sc) => `
            <div class="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-100 bg-slate-50/70">
              <div class="min-w-0">
                <p class="text-sm font-bold text-slate-900">${escapeHtml(sc.label)} <span class="text-brand-700 font-extrabold ml-1">${escapeHtml(sc.timeWib)} WIB</span></p>
                <p class="text-xs text-slate-500 mt-0.5">${escapeHtml(sc.plotTarget)} • ${sc.durationMin} menit ${sc.skipOnRain ? '• Tunda saat hujan' : ''}</p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button type="button" data-run-schedule="${sc.id}" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#EEF6FD] text-sky-700 hover:bg-sky-100 border border-[#DCEBFA] transition-colors">
                  Jalankan
                </button>
                <button type="button" data-toggle-schedule="${sc.id}" data-next-enabled="${!sc.enabled}" class="px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${sc.enabled ? 'bg-brand-100 text-brand-700 hover:bg-brand-200' : 'bg-slate-200 text-slate-600 hover:bg-slate-300'}">
                  ${sc.enabled ? 'Aktif' : 'Nonaktif'}
                </button>
                <button type="button" data-delete-schedule="${sc.id}" data-schedule-label="${escapeHtml(sc.label)}" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50">Hapus</button>
              </div>
            </div>
          `
            )
            .join('')
        : '<p class="text-xs text-slate-400">Belum ada jadwal penyiraman harian.</p>';

      secondaryBody.innerHTML = `
        <div class="bg-[#F5F2FC] rounded-2xl border border-[#E7E0F8] p-6 space-y-4">
          <h3 class="font-bold text-slate-900 text-base">Kontrol Pompa Utama</h3>
          <p class="text-xs text-slate-600">Status saat ini: <strong>${isOn ? 'NYALA' : 'MATI'} (${isAuto ? 'Otomatis' : 'Manual'})</strong></p>
          <div class="flex gap-2">
            <button type="button" id="sub-mode-auto" class="flex-1 py-2 rounded-xl text-xs font-bold ${isAuto ? 'bg-purple-600 text-white' : 'bg-white text-slate-700 border border-slate-200'}">Mode Otomatis</button>
            <button type="button" id="sub-mode-manual" class="flex-1 py-2 rounded-xl text-xs font-bold ${!isAuto ? 'bg-purple-600 text-white' : 'bg-white text-slate-700 border border-slate-200'}">Mode Manual</button>
          </div>
          <button type="button" id="sub-pump-toggle" class="w-full py-2.5 rounded-xl text-sm font-bold text-white transition-colors ${isOn ? 'bg-rose-600 hover:bg-rose-700' : 'bg-brand-600 hover:bg-brand-700'}">
            ${isOn ? 'Matikan Pompa Sekarang' : 'Nyalakan Pompa Sekarang'}
          </button>
          <div class="pt-2 border-t border-purple-200/60">
            <button type="button" id="btn-sim-dry" class="w-full py-2 rounded-xl bg-white hover:bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold transition-colors">
              Simulasi Tanah Kering (Uji Otomatis)
            </button>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-[#EEF2EF] p-6 space-y-4 md:col-span-2">
          <h3 class="font-bold text-slate-900 text-base">Batas Kelembapan Otomatis</h3>
          <p class="text-xs text-slate-500">Dalam mode Otomatis, penyiraman otomatis menyala jika tanah kering di bawah batas bawah (kecuali peluang hujan ≥ 60%) dan mati saat mencapai batas atas.</p>
          <div class="space-y-3 pt-1">
            <div>
              <div class="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                <span>Mulai Siram Jika di Bawah</span>
                <span id="sub-min-val">${state.minMoistureThreshold}%</span>
              </div>
              <input id="sub-min-slider" type="range" min="20" max="65" value="${state.minMoistureThreshold}" class="w-full irigasi-slider" />
            </div>
            <div>
              <div class="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                <span>Berhenti Siram Jika Mencapai</span>
                <span id="sub-max-val">${state.maxMoistureThreshold}%</span>
              </div>
              <input id="sub-max-slider" type="range" min="65" max="90" value="${state.maxMoistureThreshold}" class="w-full irigasi-slider" />
            </div>
          </div>
          <button type="button" id="sub-save-thresholds" class="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold">
            Simpan Batas Otomatis
          </button>
        </div>

        <!-- Daily Watering Schedules Card -->
        <div class="bg-white rounded-2xl border border-[#EEF2EF] p-6 space-y-4 md:col-span-2 lg:col-span-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="font-bold text-slate-900 text-base">Jadwal Penyiraman Harian</h3>
              <p class="text-xs text-slate-500">Tersimpan di database per akun — otomatis ditunda jika hujan.</p>
            </div>
          </div>
          <div class="space-y-2.5">${schedulesHtml}</div>
          <form id="form-add-schedule" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-100">
            <input type="text" id="sched-label" required placeholder="Nama jadwal (mis. Siram Malam)" class="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium focus:bg-white focus:border-brand-600 focus:outline-none">
            <select id="sched-target" class="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium focus:bg-white focus:border-brand-600 focus:outline-none">${plotOptions}</select>
            <input type="time" id="sched-time" required value="07:00" class="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium focus:bg-white focus:border-brand-600 focus:outline-none">
            <input type="number" id="sched-duration" min="5" max="120" value="15" placeholder="Durasi (menit)" class="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium focus:bg-white focus:border-brand-600 focus:outline-none">
            <button type="submit" class="h-10 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold">+ Tambah Jadwal</button>
          </form>
        </div>
      `;

      document.getElementById('sub-mode-auto')?.addEventListener('click', () => modeBtnAuto?.click());
      document.getElementById('sub-mode-manual')?.addEventListener('click', () => modeBtnManual?.click());
      document.getElementById('sub-pump-toggle')?.addEventListener('click', () => pumpSwitch?.click());

      document.getElementById('btn-sim-dry')?.addEventListener('click', async () => {
        if (state.plots.length === 0) return;
        const firstPlot = state.plots[0];
        const dryVal = Math.max(18, state.minMoistureThreshold - 10);
        rainDelayLogged = false;
        await persistSettings(
          {
            pumpMode: 'otomatis',
            plotUpdates: [{ id: firstPlot.id, moisture: dryVal, pumpOn: false }],
            customLog: {
              title: `Simulasi Sensor: ${firstPlot.name} Kering (${dryVal}%)`,
              subtitle: 'Pengujian Otomatisasi Lahan',
              tag: 'Simulasi',
              tone: 'amber',
            },
          },
          `${firstPlot.name} diturunkan ke ${dryVal}%. Pantau respons otomatis dalam 4 detik!`
        );
      });

      const minSlider = document.getElementById('sub-min-slider');
      const maxSlider = document.getElementById('sub-max-slider');
      let draftMin = state.minMoistureThreshold;
      let draftMax = state.maxMoistureThreshold;

      minSlider?.addEventListener('input', (e) => {
        draftMin = Number(e.target.value);
        document.getElementById('sub-min-val').textContent = `${draftMin}%`;
      });
      maxSlider?.addEventListener('input', (e) => {
        draftMax = Number(e.target.value);
        document.getElementById('sub-max-val').textContent = `${draftMax}%`;
      });

      document.getElementById('sub-save-thresholds')?.addEventListener('click', async () => {
        await persistSettings(
          { minMoistureThreshold: draftMin, maxMoistureThreshold: draftMax, logAction: 'threshold-change' },
          'Batas kelembapan otomatis disimpan ke database.'
        );
      });

      document.getElementById('form-add-schedule')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const label = document.getElementById('sched-label')?.value.trim() || '';
        const plotTarget = document.getElementById('sched-target')?.value || 'Semua Petak';
        const timeWib = document.getElementById('sched-time')?.value || '';
        const durationMin = Number(document.getElementById('sched-duration')?.value || 15);
        if (!label || !timeWib) return;

        const { ok, data } = await apiRequest('/api/schedules', {
          method: 'POST',
          body: JSON.stringify({ label, plotTarget, timeWib, durationMin, skipOnRain: true }),
        });
        if (!ok || !data.ok) {
          showToast(data.message || 'Gagal menambah jadwal.', 'error');
          return;
        }
        applyDashboardSnapshot(data);
        showToast(`Jadwal "${label}" berhasil ditambahkan.`);
      });

      secondaryBody.querySelectorAll('[data-run-schedule]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.getAttribute('data-run-schedule'));
          const sc = state.schedules.find((item) => item.id === id);
          if (sc) await executeSchedule(sc, { manualTest: true });
        });
      });

      secondaryBody.querySelectorAll('[data-toggle-schedule]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.getAttribute('data-toggle-schedule'));
          const enabled = btn.getAttribute('data-next-enabled') === 'true';
          const { ok, data } = await apiRequest('/api/schedules', {
            method: 'PATCH',
            body: JSON.stringify({ id, enabled }),
          });
          if (ok && data.ok) {
            applyDashboardSnapshot(data);
            showToast(enabled ? 'Jadwal diaktifkan.' : 'Jadwal dinonaktifkan.', 'info');
          }
        });
      });

      secondaryBody.querySelectorAll('[data-delete-schedule]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.getAttribute('data-delete-schedule'));
          const schedLabel = btn.getAttribute('data-schedule-label') || 'jadwal ini';
          const okConfirm = await openConfirmModal({
            title: `Hapus Jadwal "${schedLabel}"?`,
            message: 'Jadwal penyiraman harian ini akan dihapus dari database.',
            confirmLabel: 'Ya, Hapus Jadwal',
            variant: 'danger',
          });
          if (!okConfirm) return;
          const { ok, data } = await apiRequest('/api/schedules', {
            method: 'DELETE',
            body: JSON.stringify({ id }),
          });
          if (ok && data.ok) {
            applyDashboardSnapshot(data);
            showToast('Jadwal dihapus.', 'info');
          }
        });
      });
    } else if (section === 'cuaca') {
      const w = weatherState;
      const forecastHtml = w.forecast
        .map(
          (f) => `
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-100 text-center">
            <p class="text-xs font-bold text-slate-500">${f.dayName}</p>
            <div class="my-2 flex justify-center">${getSmallWeatherIcon(f.iconType)}</div>
            <p class="text-xs font-bold text-slate-800">${f.max}° / ${f.min}°</p>
            <p class="text-[11px] text-slate-500 mt-0.5 truncate">${f.label}</p>
          </div>
        `
        )
        .join('');

      secondaryBody.innerHTML = `
        <div class="bg-[#EEF6FD] rounded-2xl border border-[#DCEBFA] p-6 space-y-4 md:col-span-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p class="text-xs font-bold uppercase text-sky-700">Cuaca Live • ${escapeHtml(state.locationName)}</p>
              <p class="text-3xl font-extrabold text-slate-900 mt-1">${w.temp}°C • ${w.condition}</p>
            </div>
            <button type="button" id="sub-change-location-btn" class="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-sky-700 text-xs font-bold border border-sky-200">
              Ubah Lokasi Lahan
            </button>
          </div>
          <p class="text-sm text-slate-600">${w.adviceLong}</p>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">${forecastHtml}</div>
        </div>
        <div class="bg-white rounded-2xl border border-[#EEF2EF] p-6 space-y-2.5">
          <h3 class="font-bold text-slate-900 text-base">Info Cuaca Lahan</h3>
          <div class="flex justify-between text-sm py-1.5 border-b border-slate-100"><span class="text-slate-500">Lokasi</span><span class="font-bold text-right">${escapeHtml(state.locationName)}</span></div>
          <div class="flex justify-between text-sm py-1.5 border-b border-slate-100"><span class="text-slate-500">Kelembapan Udara</span><span class="font-bold">${w.humidity}%</span></div>
          <div class="flex justify-between text-sm py-1.5 border-b border-slate-100"><span class="text-slate-500">Kecepatan Angin</span><span class="font-bold">${w.wind} km/jam</span></div>
          <div class="flex justify-between text-sm py-1.5 border-b border-slate-100"><span class="text-slate-500">Peluang Hujan</span><span class="font-bold text-sky-700">${w.rainChance}% (${w.adviceShort})</span></div>
          <div class="flex justify-between text-sm py-1.5"><span class="text-slate-500">Pembaruan</span><span class="font-semibold text-slate-600">${w.updatedAt}</span></div>
        </div>
      `;
      document.getElementById('sub-change-location-btn')?.addEventListener('click', openLocationModal);
    } else if (section === 'laporan') {
      const estCost = Math.round(state.energyKwh * state.tariffPerKwh);
      const tankLiters = Math.round((state.tankLevelPct / 100) * state.tankCapacityLiters);
      const printedAt = new Intl.DateTimeFormat('id-ID', {
        dateStyle: 'full',
        timeStyle: 'short',
      }).format(new Date());

      const buildLogRows = (items) => {
        if (!items.length) {
          return '<tr><td colspan="3" class="py-6 text-center text-slate-400">Tidak ada riwayat yang cocok.</td></tr>';
        }
        return items
          .map(
            (a) => `
            <tr class="border-b border-slate-100 last:border-0">
              <td class="py-3 pr-4 font-bold text-slate-800">${escapeHtml(a.title)}</td>
              <td class="py-3 px-3 text-slate-500">${escapeHtml(a.subtitle)}</td>
              <td class="py-3 pl-3 text-right">
                <span class="inline-flex px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">${escapeHtml(a.tag)}</span>
              </td>
            </tr>
          `
          )
          .join('');
      };

      const plotSummaryRows = state.plots
        .map((p) => {
          const b = getCropMoistureBadge(p.crop, p.moisture);
          return `
            <tr class="border-b border-slate-100 last:border-0">
              <td class="py-2 pr-3 font-bold text-slate-800">${escapeHtml(p.name)}</td>
              <td class="py-2 px-3 text-slate-600">${escapeHtml(p.crop)} (Ideal ${b.range})</td>
              <td class="py-2 px-3 font-bold">${p.moisture}% (${b.text})</td>
              <td class="py-2 pl-3 text-right">${p.pumpOn ? 'Menyiram (ON)' : 'Mati'}</td>
            </tr>
          `;
        })
        .join('');

      secondaryBody.innerHTML = `
        <!-- Formal Header (Visible only when Printing / Save as PDF) -->
        <div class="print-only hidden md:col-span-2 lg:col-span-3 pb-4 mb-2 border-b-2 border-brand-600">
          <div class="flex items-start justify-between gap-4">
            <div>
              <p class="text-xs font-bold uppercase tracking-wider text-brand-700">Laporan Pemantauan Lahan AgroCare</p>
              <h2 class="text-xl font-extrabold text-slate-900 mt-0.5">${escapeHtml(activeUser.farmName || 'Lahan Pertanian')}</h2>
              <p class="text-xs text-slate-600 mt-1">Pemilik: <strong>${escapeHtml(activeUser.fullName)}</strong> • Lokasi Cuaca: ${escapeHtml(state.locationName)}</p>
            </div>
            <div class="text-right text-xs text-slate-500">
              <p>Dicetak pada:</p>
              <p class="font-bold text-slate-800">${escapeHtml(printedAt)}</p>
              <p class="mt-0.5">Tandon: ${state.tankLevelPct}% (${tankLiters.toLocaleString('id-ID')} / ${state.tankCapacityLiters.toLocaleString('id-ID')} L)</p>
            </div>
          </div>
        </div>

        <div class="bg-[#EFF8F1] rounded-2xl border border-[#E1EFE4] p-6">
          <p class="text-xs font-semibold text-brand-700">Air Dihemat (Tunda Hujan)</p>
          <p class="text-2xl font-extrabold text-slate-900 mt-1">${state.waterSavedLiters.toLocaleString('id-ID')} Liter</p>
          <p class="text-xs text-slate-600 mt-2">Total air terpakai tercatat: <strong>${state.waterUsedLiters.toLocaleString('id-ID')} Liter</strong>.</p>
        </div>
        <div class="bg-[#FEF9EA] rounded-2xl border border-[#F8EED0] p-6">
          <p class="text-xs font-semibold text-amber-700">Estimasi Biaya Listrik Aktual</p>
          <p class="text-2xl font-extrabold text-slate-900 mt-1">${formatRupiah(estCost)}</p>
          <p class="text-xs text-slate-600 mt-2">Pemakaian tercatat: <strong>${formatDecimalId(state.energyKwh, 1)} kWh</strong> (${formatRupiah(state.tariffPerKwh)}/kWh).</p>
        </div>
        <div class="no-print bg-white rounded-2xl border border-[#EEF2EF] p-6 flex flex-col justify-between">
          <div>
            <h3 class="font-bold text-slate-900">Ekspor &amp; Cetak Laporan</h3>
            <p class="text-xs text-slate-500 mt-1">Unduh CSV untuk Excel atau cetak rapi menjadi PDF (${state.activities.length} riwayat).</p>
          </div>
          <div class="mt-4 grid grid-cols-2 gap-2">
            <button type="button" id="sub-download-csv" class="py-2.5 px-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold transition-colors">Unduh CSV</button>
            <button type="button" id="sub-print-pdf" class="py-2.5 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition-colors">Cetak / PDF</button>
          </div>
        </div>

        <!-- Ringkasan Petak Lahan (Included cleanly in PDF print) -->
        <div class="bg-white rounded-2xl border border-[#EEF2EF] p-6 md:col-span-2 lg:col-span-3">
          <h3 class="font-bold text-slate-900 text-base mb-3">Ringkasan Kondisi Petak Lahan (${state.plots.length} Petak)</h3>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs min-w-[480px]">
              <thead>
                <tr class="border-b border-slate-100 text-[11px] uppercase text-slate-400">
                  <th class="pb-2 pr-3">PETAK</th>
                  <th class="pb-2 px-3">TANAMAN</th>
                  <th class="pb-2 px-3">KELEMBAPAN</th>
                  <th class="pb-2 pl-3 text-right">POMPA</th>
                </tr>
              </thead>
              <tbody>${plotSummaryRows}</tbody>
            </table>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-[#EEF2EF] p-6 md:col-span-2 lg:col-span-3">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 class="font-bold text-slate-900 text-base">Riwayat Aktivitas Lengkap (${state.activities.length} Catatan)</h3>
            <input
              type="search"
              id="report-log-search"
              placeholder="Cari riwayat aktivitas..."
              class="no-print h-9 w-full sm:w-64 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium focus:bg-white focus:border-brand-600 focus:outline-none"
            >
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs min-w-[520px]">
              <thead>
                <tr class="border-b border-slate-100 text-[11px] uppercase text-slate-400">
                  <th class="pb-2.5 pr-4">AKTIVITAS</th>
                  <th class="pb-2.5 px-3">KETERANGAN</th>
                  <th class="pb-2.5 pl-3 text-right">LABEL</th>
                </tr>
              </thead>
              <tbody id="report-logs-tbody">${buildLogRows(state.activities)}</tbody>
            </table>
          </div>
        </div>
      `;
      document.getElementById('sub-download-csv')?.addEventListener('click', downloadCsvReport);
      document.getElementById('sub-print-pdf')?.addEventListener('click', () => window.print());
      document.getElementById('report-log-search')?.addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        const filteredLogs = !q
          ? state.activities
          : state.activities.filter((a) =>
              `${a.title} ${a.subtitle} ${a.tag}`.toLowerCase().includes(q)
            );
        const tbody = document.getElementById('report-logs-tbody');
        if (tbody) tbody.innerHTML = buildLogRows(filteredLogs);
      });
    } else if (section === 'pengaturan-alat') {
      const plnPresets = [
        { label: '900 VA Subsidi (Rp 605)', val: 605 },
        { label: '900 VA Non-Sub (Rp 1.352)', val: 1352 },
        { label: '1300/2200 VA (Rp 1.445)', val: 1445 },
        { label: '3500+ VA (Rp 1.700)', val: 1700 },
      ];

      secondaryBody.innerHTML = `
        <div class="md:col-span-2 space-y-5">
          <div class="bg-white rounded-2xl border border-[#EEF2EF] p-6 space-y-4">
            <h3 class="font-bold text-slate-900 text-base">Edit Profil &amp; Ganti Kata Sandi</h3>
            <form id="form-edit-profile" class="space-y-4">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="prof-fullname" class="block text-xs font-bold text-slate-700 mb-1.5">Nama Lengkap</label>
                  <input type="text" id="prof-fullname" required value="${escapeHtml(activeUser.fullName)}" class="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:bg-white focus:border-brand-600 focus:outline-none">
                </div>
                <div>
                  <label for="prof-farmname" class="block text-xs font-bold text-slate-700 mb-1.5">Nama Lahan / Kebun</label>
                  <input type="text" id="prof-farmname" value="${escapeHtml(activeUser.farmName || '')}" class="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:bg-white focus:border-brand-600 focus:outline-none">
                </div>
              </div>
              <div class="pt-3 border-t border-slate-100">
                <p class="text-xs font-semibold text-slate-500 mb-3">Ganti Kata Sandi (Opsional — kosongkan jika tidak ingin mengubah)</p>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label for="prof-cur-pass" class="block text-xs font-bold text-slate-700 mb-1.5">Kata Sandi Saat Ini</label>
                    <input type="password" id="prof-cur-pass" placeholder="Masukkan sandi lama" class="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:bg-white focus:border-brand-600 focus:outline-none">
                  </div>
                  <div>
                    <label for="prof-new-pass" class="block text-xs font-bold text-slate-700 mb-1.5">Kata Sandi Baru</label>
                    <input type="password" id="prof-new-pass" placeholder="Min. 8 karakter (A-Z, a-z, 0-9)" class="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:bg-white focus:border-brand-600 focus:outline-none">
                  </div>
                </div>
                <div id="prof-password-meter" class="hidden mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2"></div>
              </div>
              <button type="submit" id="btn-save-profile" class="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold">
                Simpan Perubahan Profil
              </button>
            </form>
          </div>

          <div class="bg-white rounded-2xl border border-[#EEF2EF] p-6 space-y-4">
            <div>
              <h3 class="font-bold text-slate-900 text-base">Kapasitas Tandon &amp; Tarif Listrik PLN</h3>
              <p class="text-xs text-slate-500 mt-0.5">Sesuaikan ukuran tandon air dan tarif listrik per kWh agar perhitungan liter dan biaya Rupiah akurat.</p>
            </div>
            <form id="form-system-config" class="space-y-4">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="sys-tank-capacity" class="block text-xs font-bold text-slate-700 mb-1.5">Kapasitas Tandon (Liter)</label>
                  <input type="number" id="sys-tank-capacity" min="100" max="50000" step="50" required value="${state.tankCapacityLiters}" class="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:bg-white focus:border-brand-600 focus:outline-none">
                </div>
                <div>
                  <label for="sys-tariff" class="block text-xs font-bold text-slate-700 mb-1.5">Tarif Listrik PLN (Rp / kWh)</label>
                  <input type="number" id="sys-tariff" min="100" max="10000" step="1" required value="${state.tariffPerKwh}" class="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:bg-white focus:border-brand-600 focus:outline-none">
                </div>
              </div>
              <div class="flex flex-wrap gap-1.5">
                ${plnPresets
                  .map(
                    (p) => `
                  <button type="button" data-pln-preset="${p.val}" class="px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                      Number(state.tariffPerKwh) === p.val
                        ? 'bg-amber-600 text-white'
                        : 'bg-[#FEF9EA] text-amber-800 border border-[#F5E1B0] hover:bg-amber-100'
                    }">${p.label}</button>
                `
                  )
                  .join('')}
              </div>
              <button type="submit" id="btn-save-system-config" class="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold">
                Simpan Tandon &amp; Tarif PLN
              </button>
            </form>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-[#EEF2EF] p-6 space-y-3 h-fit">
          <h3 class="font-bold text-slate-900 text-base">Lokasi &amp; Ringkasan Sistem</h3>
          <div class="p-3.5 rounded-xl bg-[#EEF6FD] border border-[#DCEBFA] space-y-2">
            <p class="text-xs font-semibold text-sky-800">Lokasi Prakiraan Cuaca</p>
            <p class="text-sm font-bold text-slate-900">${escapeHtml(state.locationName)}</p>
            <button type="button" id="settings-change-loc" class="px-3 py-1.5 rounded-lg bg-white text-sky-700 text-xs font-bold border border-sky-200 hover:bg-sky-50">Ubah Lokasi</button>
          </div>
          <div class="flex items-center justify-between p-3 rounded-xl bg-[#EFF8F1]"><span class="text-xs font-semibold">Email Terdaftar</span><span class="text-xs font-bold text-brand-700 truncate max-w-[140px]">${escapeHtml(activeUser.email || 'Belum diisi')}</span></div>
          <div class="flex items-center justify-between p-3 rounded-xl bg-[#EFF8F1]"><span class="text-xs font-semibold">Kapasitas Tandon</span><span class="text-xs font-bold text-brand-700">${state.tankCapacityLiters.toLocaleString('id-ID')} Liter</span></div>
          <div class="flex items-center justify-between p-3 rounded-xl bg-[#EFF8F1]"><span class="text-xs font-semibold">Tarif Listrik</span><span class="text-xs font-bold text-brand-700">${formatRupiah(state.tariffPerKwh)}/kWh</span></div>
          <div class="flex items-center justify-between p-3 rounded-xl bg-[#EFF8F1]"><span class="text-xs font-semibold">Total Petak Aktif</span><span class="text-xs font-bold text-brand-700">${state.plots.length} Petak</span></div>
          <div class="flex items-center justify-between p-3 rounded-xl bg-[#EFF8F1]"><span class="text-xs font-semibold">Jadwal Aktif</span><span class="text-xs font-bold text-brand-700">${state.schedules.filter((s) => s.enabled).length} Jadwal</span></div>
          <div class="p-3.5 rounded-xl bg-[#FEF9EA] border border-[#F8EED0] space-y-2.5">
            <p class="text-xs font-semibold text-amber-800">Reset Cepat Data Sensor &amp; Listrik</p>
            <div class="flex flex-wrap gap-2">
              <button type="button" id="settings-reset-energy" class="px-3 py-1.5 rounded-lg bg-white text-amber-700 text-xs font-bold border border-amber-200 hover:bg-amber-50">Reset Listrik (0 kWh)</button>
              <button type="button" id="settings-reset-soil" class="px-3 py-1.5 rounded-lg bg-white text-brand-700 text-xs font-bold border border-brand-200 hover:bg-brand-50">Reset Kelembapan (65%)</button>
            </div>
          </div>
        </div>
      `;

      document.getElementById('settings-change-loc')?.addEventListener('click', openLocationModal);
      document.getElementById('settings-reset-energy')?.addEventListener('click', handleResetEnergy);
      document.getElementById('settings-reset-soil')?.addEventListener('click', handleResetSoil);
      secondaryBody.querySelectorAll('[data-pln-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = Number(btn.getAttribute('data-pln-preset'));
          const input = document.getElementById('sys-tariff');
          if (input && Number.isFinite(val)) input.value = String(val);
        });
      });
      document.getElementById('form-system-config')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const tankCapacityLiters = Number(document.getElementById('sys-tank-capacity')?.value || 2000);
        const tariffPerKwh = Number(document.getElementById('sys-tariff')?.value || 1445);
        await persistSettings(
          { tankCapacityLiters, tariffPerKwh, logAction: 'system-config' },
          `Tandon (${tankCapacityLiters.toLocaleString('id-ID')} L) & tarif PLN (${formatRupiah(tariffPerKwh)}/kWh) disimpan.`
        );
      });
      const profNewPassInput = document.getElementById('prof-new-pass');
      const profPassMeter = document.getElementById('prof-password-meter');
      profNewPassInput?.addEventListener('input', () => {
        renderProfilePasswordMeter(profPassMeter, profNewPassInput.value, {
          fullName: document.getElementById('prof-fullname')?.value || activeUser.fullName,
          username: activeUser.username,
          email: activeUser.email,
        });
      });

      document.getElementById('form-edit-profile')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fullName = document.getElementById('prof-fullname')?.value.trim() || '';
        const farmName = document.getElementById('prof-farmname')?.value.trim() || '';
        const currentPassword = document.getElementById('prof-cur-pass')?.value || '';
        const newPassword = document.getElementById('prof-new-pass')?.value || '';
        if (!fullName) {
          showToast('Nama Lengkap tidak boleh kosong.', 'error');
          return;
        }
        if (newPassword || currentPassword) {
          if (!currentPassword) {
            showToast('Masukkan kata sandi saat ini untuk mengganti sandi.', 'error');
            return;
          }
          const pwEval = evaluatePasswordStrength(newPassword, {
            fullName,
            username: activeUser.username,
            email: activeUser.email,
          });
          if (!pwEval.ok) {
            showToast(pwEval.message, 'error');
            return;
          }
        }
        const { ok, data } = await apiRequest('/api/profile', {
          method: 'PATCH',
          body: JSON.stringify({ fullName, farmName, currentPassword, newPassword }),
        });
        if (!ok || !data.ok) {
          showToast(data.message || 'Gagal menyimpan profil.', 'error');
          return;
        }
        applyUserProfile(data.user);
        try {
          localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(data.user));
        } catch {
          // Ignore storage error
        }
        showToast(data.message || 'Profil berhasil diperbarui.');
        const dash = await apiRequest('/api/dashboard');
        if (dash.ok && dash.data.ok) applyDashboardSnapshot(dash.data);
      });
    } else if (section === 'bantuan') {
      secondaryBody.innerHTML = `
        <div class="bg-white rounded-2xl border border-[#EEF2EF] p-6 space-y-3 md:col-span-3">
          <h3 class="font-bold text-slate-900">Cara Mudah Menggunakan AgroCare</h3>
          <ul class="space-y-2 text-sm text-slate-600 list-disc pl-5">
            <li><strong>Otomatisasi Real-Time:</strong> Saat tanah kering (&lt; batas minimum) dalam mode <em>Otomatis</em>, sistem menyiram otomatis dan berhenti ketika cukup lembap — atau menunda siram jika peluang hujan Open-Meteo tinggi (≥ 60%).</li>
            <li><strong>Isi Tandon &amp; Biaya Listrik:</strong> Sisa air tandon dan biaya listrik diperbarui sesuai pemakaian penyiraman. Klik tombol <em>Isi</em> pada kartu tandon untuk mengisi ulang hingga 100%.</li>
            <li><strong>Jadwal Harian &amp; Petak Lahan:</strong> Tambah/edit petak tanaman di tabel dashboard atau atur jadwal siram rutin di menu <em>Jadwal &amp; Siram</em>.</li>
            <li><strong>Profil &amp; Lokasi Cuaca:</strong> Ubah nama kebun, kata sandi, dan kota lokasi kebun di menu <em>Pengaturan Alat</em> atau langsung lewat tombol <em>Ubah Lokasi</em>.</li>
          </ul>
        </div>
      `;
    } else if (section === 'admin') {
      const stats = adminState.stats || {
        totalUsers: adminState.users.length,
        verifiedUsers: adminState.users.filter((u) => u.emailVerified).length,
        unverifiedUsers: adminState.users.filter((u) => !u.emailVerified).length,
        adminCount: adminState.users.filter((u) => u.role === 'admin').length,
      };
      const filtered = getFilteredAdminUsers();
      const filterPills = [
        { key: 'all', label: `Semua (${stats.totalUsers})` },
        { key: 'verified', label: `Terverifikasi (${stats.verifiedUsers})` },
        { key: 'unverified', label: `Belum Verif (${stats.unverifiedUsers})` },
        { key: 'admin', label: `Admin (${stats.adminCount})` },
      ];

      secondaryBody.innerHTML = `
        <div class="md:col-span-2 lg:col-span-3 space-y-5">
          <!-- 4 Pastel Admin Stat Cards -->
          <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div class="bg-[#EFF8F1] rounded-2xl border border-[#E1EFE4] p-5 flex items-start justify-between gap-3">
              <div>
                <p class="text-[12.5px] font-semibold text-brand-700">Total Pengguna</p>
                <p class="text-[26px] font-extrabold text-slate-900 mt-1 leading-tight">${stats.totalUsers}</p>
                <p class="text-[12px] text-slate-500 mt-1.5">Semua akun terdaftar</p>
              </div>
              <div class="w-10 h-10 rounded-xl bg-[#DCF1E1] text-brand-700 flex items-center justify-center flex-shrink-0" aria-hidden="true">
                <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
              </div>
            </div>

            <div class="bg-[#EEF6FD] rounded-2xl border border-[#DCEBFA] p-5 flex items-start justify-between gap-3">
              <div>
                <p class="text-[12.5px] font-semibold text-sky-700">Email Terverifikasi</p>
                <p class="text-[26px] font-extrabold text-slate-900 mt-1 leading-tight">${stats.verifiedUsers}</p>
                <p class="text-[12px] text-slate-500 mt-1.5">Sudah konfirmasi OTP</p>
              </div>
              <div class="w-10 h-10 rounded-xl bg-[#DCEEFB] text-sky-700 flex items-center justify-center flex-shrink-0" aria-hidden="true">
                <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              </div>
            </div>

            <div class="bg-[#FEF9EA] rounded-2xl border border-[#F8EED0] p-5 flex items-start justify-between gap-3">
              <div>
                <p class="text-[12.5px] font-semibold text-amber-700">Belum Verifikasi</p>
                <p class="text-[26px] font-extrabold text-slate-900 mt-1 leading-tight">${stats.unverifiedUsers}</p>
                <p class="text-[12px] text-slate-500 mt-1.5">Menunggu OTP email</p>
              </div>
              <div class="w-10 h-10 rounded-xl bg-[#FDECC8] text-amber-700 flex items-center justify-center flex-shrink-0" aria-hidden="true">
                <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              </div>
            </div>

            <div class="bg-[#F5F2FC] rounded-2xl border border-[#E7E0F8] p-5 flex items-start justify-between gap-3">
              <div>
                <p class="text-[12.5px] font-semibold text-purple-700">Total Admin</p>
                <p class="text-[26px] font-extrabold text-slate-900 mt-1 leading-tight">${stats.adminCount}</p>
                <p class="text-[12px] text-slate-500 mt-1.5">Akses pengelola penuh</p>
              </div>
              <div class="w-10 h-10 rounded-xl bg-[#EAE2FA] text-purple-700 flex items-center justify-center flex-shrink-0" aria-hidden="true">
                <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
              </div>
            </div>
          </div>

          <!-- Users Directory Table Card -->
          <div class="bg-white rounded-2xl border border-[#EEF2EF] p-5 sm:p-6 shadow-[0_1px_2px_rgba(16,24,40,0.03)] space-y-4">
            <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div class="relative flex-1 max-w-md">
                <svg class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input
                  type="search"
                  id="admin-search-input"
                  value="${escapeHtml(adminState.search)}"
                  placeholder="Cari nama, email, username, kebun, atau kota..."
                  class="w-full h-10 pl-10 pr-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 placeholder-slate-400 focus:bg-white focus:border-brand-600 focus:outline-none"
                >
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <button type="button" id="admin-refresh-btn" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors">
                  <svg class="w-3.5 h-3.5 ${adminState.loading ? 'animate-spin' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                  <span>${adminState.loading ? 'Memuat...' : 'Muat Ulang'}</span>
                </button>
                <button type="button" id="admin-export-csv-btn" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-brand-600 bg-brand-50/70 hover:bg-brand-100 text-brand-700 text-xs font-bold transition-colors">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                  <span>Unduh CSV</span>
                </button>
              </div>
            </div>

            <!-- Filter Pills -->
            <div class="flex flex-wrap items-center justify-between gap-2 pb-1">
              <div class="flex flex-wrap items-center gap-1.5">
                ${filterPills
                  .map(
                    (f) => `
                  <button type="button" data-admin-filter="${f.key}" class="px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${
                    adminState.filter === f.key
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }">
                    ${f.label}
                  </button>
                `
                  )
                  .join('')}
              </div>
              <p id="admin-users-count" class="text-[12px] font-medium text-slate-500">
                Menampilkan ${filtered.length} dari ${adminState.users.length} akun terdaftar
              </p>
            </div>

            <!-- Table -->
            <div class="overflow-x-auto">
              <table class="w-full text-left text-[13px] min-w-[780px]">
                <thead>
                  <tr class="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <th class="pb-3 pr-4">PENGGUNA</th>
                    <th class="pb-3 px-3">EMAIL &amp; USERNAME</th>
                    <th class="pb-3 px-3">KEBUN &amp; LOKASI</th>
                    <th class="pb-3 px-3">STATUS EMAIL</th>
                    <th class="pb-3 px-3">DATA LAHAN</th>
                    <th class="pb-3 px-3">TERDAFTAR</th>
                    <th class="pb-3 pl-3 text-right">AKSI</th>
                  </tr>
                </thead>
                <tbody id="admin-users-tbody">
                  ${buildAdminRowsHtml(filtered)}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;

      const searchInput = document.getElementById('admin-search-input');
      searchInput?.addEventListener('input', (e) => {
        adminState.search = e.target.value;
        updateAdminTableOnly();
      });

      secondaryBody.querySelectorAll('[data-admin-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          adminState.filter = btn.getAttribute('data-admin-filter') || 'all';
          renderSecondaryView('admin');
        });
      });

      document.getElementById('admin-refresh-btn')?.addEventListener('click', () => {
        loadAdminUsers();
      });

      document.getElementById('admin-export-csv-btn')?.addEventListener('click', () => {
        downloadAdminUsersCsv();
      });

      bindAdminRowActions(document.getElementById('admin-users-tbody'));
    }
  }

  const ROUTE_TO_SECTION = {
    '/dashboard': 'dashboard',
    '/petak-lahan': 'petak-lahan',
    '/cuaca': 'cuaca',
    '/jadwal-siram': 'kontrol-penyiraman',
    '/kontrol-penyiraman': 'kontrol-penyiraman',
    '/laporan': 'laporan',
    '/pengaturan-alat': 'pengaturan-alat',
    '/bantuan': 'bantuan',
    '/admin': 'admin',
  };

  const SECTION_TO_ROUTE = {
    dashboard: '/dashboard',
    'petak-lahan': '/petak-lahan',
    cuaca: '/cuaca',
    'kontrol-penyiraman': '/jadwal-siram',
    laporan: '/laporan',
    'pengaturan-alat': '/pengaturan-alat',
    bantuan: '/bantuan',
    admin: '/admin',
  };

  function getSectionFromLocation() {
    const cleanPath = window.location.pathname.replace(/\/+$/, '') || '/dashboard';
    if (ROUTE_TO_SECTION[cleanPath]) return ROUTE_TO_SECTION[cleanPath];
    const hashKey = window.location.hash.replace(/^#/, '');
    if (hashKey && SECTION_TO_ROUTE[hashKey]) return hashKey;
    return 'dashboard';
  }

  function updateDocumentTitle(section) {
    if (section === 'dashboard') {
      document.title = `AgroCare — Dasbor Lahan ${activeUser.fullName}`;
    } else if (secondaryMeta[section]?.title) {
      document.title = `AgroCare — ${secondaryMeta[section].title}`;
    }
  }

  function navigateTo(section, { pushHistory = true, replaceHistory = false } = {}) {
    if (section === 'admin' && activeUser.role !== 'admin') {
      showToast('Akses ditolak. Halaman Panel Admin khusus akun Admin.', 'error');
      section = 'dashboard';
      replaceHistory = true;
    }

    currentNav = section;
    const targetPath = SECTION_TO_ROUTE[section] || '/dashboard';
    try {
      if (replaceHistory) {
        if (window.location.pathname !== targetPath || window.location.hash) {
          window.history.replaceState({ section }, '', targetPath);
        }
      } else if (pushHistory && window.location.pathname !== targetPath) {
        window.history.pushState({ section }, '', targetPath);
      }
    } catch {
      // Ignore history API errors
    }

    updateDocumentTitle(section);

    navLinks.forEach((link) => {
      const isMatch = link.getAttribute('data-nav') === section;
      link.classList.toggle('active', isMatch);
      if (isMatch) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    if (section === 'dashboard') {
      viewDashboard?.classList.remove('hidden');
      viewSecondary?.classList.add('hidden');
    } else {
      viewDashboard?.classList.add('hidden');
      viewSecondary?.classList.remove('hidden');
      renderSecondaryView(section);
      if (section === 'admin') {
        loadAdminUsers({ silent: adminState.loadedOnce });
      }
    }

    if (window.innerWidth < 1024) setSidebarOpen(false);
  }

  window.addEventListener('popstate', () => {
    navigateTo(getSectionFromLocation(), { pushHistory: false });
  });

  navLinks.forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const target = link.getAttribute('data-nav');
      if (target) navigateTo(target);
    });
  });

  jumpLinks.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-jump-nav');
      if (target) navigateTo(target);
    });
  });

  btnBackDashboard?.addEventListener('click', () => navigateTo('dashboard'));

  /* =========================================================================
     13. Live Weather Integration (Open-Meteo API)
     ========================================================================= */
  const weatherMainIconEl = document.getElementById('weather-main-icon');
  const weatherTempEl = document.getElementById('weather-temp');
  const weatherConditionEl = document.getElementById('weather-condition');
  const weatherHumidityEl = document.getElementById('weather-humidity');
  const weatherWindEl = document.getElementById('weather-wind');
  const weatherRainBannerEl = document.getElementById('weather-rain-banner');
  const weatherRainTextEl = document.getElementById('weather-rain-text');
  const weatherForecastGridEl = document.getElementById('weather-forecast-grid');

  function decodeWmoCode(code) {
    if (code === 0) return { label: 'Cerah', iconType: 'sun' };
    if (code === 1 || code === 2) return { label: 'Cerah Berawan', iconType: 'partly' };
    if (code === 3) return { label: 'Berawan', iconType: 'cloud' };
    if (code === 45 || code === 48) return { label: 'Berkabut', iconType: 'cloud' };
    if (code >= 51 && code <= 57) return { label: 'Gerimis', iconType: 'rain' };
    if (code === 61 || code === 80) return { label: 'Hujan Ringan', iconType: 'rain' };
    if (code === 63 || code === 81) return { label: 'Hujan Sedang', iconType: 'rain' };
    if (code === 65 || code === 82 || code === 66 || code === 67) return { label: 'Hujan Lebat', iconType: 'rain' };
    if (code >= 95) return { label: 'Hujan Petir', iconType: 'storm' };
    return { label: 'Berawan', iconType: 'partly' };
  }

  function getMainWeatherIcon(iconType) {
    if (iconType === 'sun') {
      return `
        <svg class="w-14 h-14" viewBox="0 0 64 64" fill="none">
          <circle cx="32" cy="32" r="14" fill="#FBBF24"/>
          <g stroke="#FBBF24" stroke-width="3" stroke-linecap="round">
            <line x1="32" y1="8" x2="32" y2="13"/><line x1="32" y1="51" x2="32" y2="56"/>
            <line x1="8" y1="32" x2="13" y2="32"/><line x1="51" y1="32" x2="56" y2="32"/>
            <line x1="15" y1="15" x2="18.5" y2="18.5"/><line x1="45.5" y1="45.5" x2="49" y2="49"/>
            <line x1="49" y1="15" x2="45.5" y2="18.5"/><line x1="18.5" y1="45.5" x2="15" y2="49"/>
          </g>
        </svg>`;
    }
    if (iconType === 'cloud') {
      return `<svg class="w-14 h-14" viewBox="0 0 64 64" fill="none"><path d="M18 46h28a9 9 0 0 0 1.4-17.9A13 13 0 0 0 22 24a11 11 0 0 0-4 22Z" fill="#CBD5E1" stroke="#94A3B8" stroke-width="1.5"/></svg>`;
    }
    if (iconType === 'rain' || iconType === 'storm') {
      return `
        <svg class="w-14 h-14" viewBox="0 0 64 64" fill="none">
          <path d="M18 40h28a8.5 8.5 0 0 0 1.3-16.9A12.5 12.5 0 0 0 22 19a10.5 10.5 0 0 0-4 21Z" fill="#CBD5E1" stroke="#94A3B8" stroke-width="1.5"/>
          <g stroke="#0284C7" stroke-width="2.6" stroke-linecap="round">
            <line x1="23" y1="45" x2="21" y2="52"/><line x1="32" y1="45" x2="30" y2="52"/><line x1="41" y1="45" x2="39" y2="52"/>
          </g>
        </svg>`;
    }
    return `
      <svg class="w-14 h-14" viewBox="0 0 64 64" fill="none">
        <circle cx="24" cy="24" r="11" fill="#FBBF24"/>
        <g stroke="#FBBF24" stroke-width="2.5" stroke-linecap="round">
          <line x1="24" y1="6" x2="24" y2="9"/><line x1="24" y1="39" x2="24" y2="42"/>
          <line x1="6" y1="24" x2="9" y2="24"/><line x1="11.3" y1="11.3" x2="13.4" y2="13.4"/>
          <line x1="34.6" y1="13.4" x2="36.7" y2="11.3"/>
        </g>
        <path d="M22 44h24a8 8 0 0 0 1.2-15.9A11 11 0 0 0 26 24.5 9.5 9.5 0 0 0 22 44Z" fill="#E2E8F0" stroke="#CBD5E1" stroke-width="1.5"/>
      </svg>`;
  }

  function getSmallWeatherIcon(iconType) {
    if (iconType === 'sun') {
      return `<svg class="w-5 h-5 text-amber-400" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
    }
    if (iconType === 'rain' || iconType === 'storm') {
      return `<svg class="w-5 h-5 text-sky-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M8 19v2"/><path d="M12 19v2"/><path d="M16 19v2"/></svg>`;
    }
    if (iconType === 'cloud') {
      return `<svg class="w-5 h-5 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>`;
    }
    return `<svg class="w-5 h-5 text-amber-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="M20 12h2"/><path d="m19.07 4.93-1.41 1.41"/><path d="M15.947 12.65a4 4 0 0 0-5.925-4.128"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/></svg>`;
  }

  function formatShortDayId(dateStr) {
    const days = ['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'];
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return days[dt.getDay()] || '---';
  }

  function renderWeatherWidget() {
    const w = weatherState;
    if (weatherMainIconEl) weatherMainIconEl.innerHTML = getMainWeatherIcon(w.iconType);
    if (weatherTempEl) weatherTempEl.textContent = `${w.temp}°C`;
    if (weatherConditionEl) weatherConditionEl.textContent = w.condition;
    if (weatherHumidityEl) weatherHumidityEl.textContent = `${w.humidity}%`;
    if (weatherWindEl) weatherWindEl.textContent = `${w.wind} km/jam`;

    if (weatherRainBannerEl && weatherRainTextEl) {
      weatherRainTextEl.textContent = w.bannerText || `${w.rainChance}% - ${w.adviceShort}`;
      if (w.bannerTone === 'rain') {
        weatherRainBannerEl.className =
          'mt-3 px-3 py-2 rounded-xl bg-[#EEF6FD] border border-[#DCEBFA] flex items-center justify-between gap-2 text-[12px]';
        weatherRainTextEl.className = 'font-bold text-sky-700';
      } else if (w.bannerTone === 'watch') {
        weatherRainBannerEl.className =
          'mt-3 px-3 py-2 rounded-xl bg-[#FEF9EA] border border-[#F8EED0] flex items-center justify-between gap-2 text-[12px]';
        weatherRainTextEl.className = 'font-bold text-amber-700';
      } else {
        weatherRainBannerEl.className =
          'mt-3 px-3 py-2 rounded-xl bg-[#EFF8F1] border border-[#E1EFE4] flex items-center justify-between gap-2 text-[12px]';
        weatherRainTextEl.className = 'font-bold text-brand-700';
      }
    }

    if (weatherForecastGridEl && w.forecast.length > 0) {
      weatherForecastGridEl.innerHTML = w.forecast
        .map(
          (f) => `
          <div class="p-2 rounded-xl bg-slate-50/70">
            <p class="text-[11px] font-bold text-slate-400">${f.dayName}</p>
            <div class="my-1.5 flex justify-center" aria-hidden="true">${getSmallWeatherIcon(f.iconType)}</div>
            <p class="text-[11.5px] font-bold text-slate-800">${f.max}° / ${f.min}°</p>
          </div>
        `
        )
        .join('');
    }
  }

  async function fetchLiveWeather() {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(state.latitude)}&longitude=${encodeURIComponent(state.longitude)}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&hourly=precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Asia%2FJakarta`;

    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      const current = data.current || {};
      const weatherCode = Number(current.weather_code ?? 0);
      const decoded = decodeWmoCode(weatherCode);
      const isDrizzleNow = weatherCode >= 51 && weatherCode <= 57;
      const isRainingNow = weatherCode >= 61;

      let rainChance = 0;
      if (current.time && Array.isArray(data.hourly?.time) && Array.isArray(data.hourly?.precipitation_probability)) {
        const hourKey = `${String(current.time).slice(0, 13)}:00`;
        const idx = data.hourly.time.indexOf(hourKey);
        if (idx !== -1 && data.hourly.precipitation_probability[idx] != null) {
          rainChance = Math.round(data.hourly.precipitation_probability[idx]);
        }
      }

      let shouldSkipRain = false;
      let bannerTone = 'safe';
      let adviceShort = 'Aman Menyiram';
      let bannerText = `${rainChance}% - Aman Menyiram`;
      let adviceLong = 'Cuaca cukup cerah dengan peluang hujan rendah. Jadwal penyiraman berjalan normal.';

      if (isRainingNow || rainChance >= 60) {
        shouldSkipRain = true;
        bannerTone = 'rain';
        adviceShort = isRainingNow ? 'Sedang Hujan (Tunda Siram)' : 'Otomatis Tunda Siram';
        bannerText =
          isRainingNow && rainChance < 60
            ? `Sedang ${decoded.label} (${rainChance}%) - Tunda Siram`
            : `${rainChance}% - Otomatis Tunda Siram`;
        adviceLong = isRainingNow
          ? `Saat ini sedang ${decoded.label.toLowerCase()} (peluang hujan per jam ${rainChance}%). Sistem otomatis menunda penyiraman untuk menghemat air tandon dan listrik.`
          : `Peluang hujan saat ini tinggi (${rainChance}%). Sistem otomatis menunda penyiraman untuk menghemat air tandon dan listrik.`;
      } else if (isDrizzleNow) {
        shouldSkipRain = false;
        bannerTone = 'watch';
        adviceShort = 'Gerimis Ringan (Pantau)';
        bannerText = `${rainChance}% - Gerimis (Pantau Siram)`;
        adviceLong = `Terdeteksi gerimis ringan saat ini dengan peluang hujan ${rainChance}%. Air gerimis biasanya belum cukup membasahi akar, sehingga sistem tetap memantau kelembapan tanah.`;
      } else if (rainChance >= 35) {
        shouldSkipRain = false;
        bannerTone = 'watch';
        adviceShort = 'Siaga Hujan';
        bannerText = `${rainChance}% - Siaga Hujan`;
        adviceLong = `Ada potensi hujan ringan hingga sedang (${rainChance}%). Sistem memantau kelembapan tanah sebelum menyalakan pompa.`;
      }

      const daily = data.daily || {};
      const forecast = [];
      const count = Math.min(4, Array.isArray(daily.time) ? daily.time.length : 0);
      for (let i = 0; i < count; i++) {
        const dInfo = decodeWmoCode(Number(daily.weather_code?.[i]));
        forecast.push({
          dayName: formatShortDayId(daily.time[i]),
          max: Math.round(daily.temperature_2m_max?.[i] ?? 0),
          min: Math.round(daily.temperature_2m_min?.[i] ?? 0),
          label: dInfo.label,
          iconType: dInfo.iconType,
        });
      }

      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');

      weatherState.loaded = true;
      weatherState.weatherCode = weatherCode;
      weatherState.temp = Math.round(current.temperature_2m ?? 0);
      weatherState.condition = decoded.label;
      weatherState.iconType = decoded.iconType;
      weatherState.humidity = Math.round(current.relative_humidity_2m ?? 0);
      weatherState.wind = Math.round(current.wind_speed_10m ?? 0);
      weatherState.rainChance = rainChance;
      weatherState.shouldSkipRain = shouldSkipRain;
      weatherState.bannerTone = bannerTone;
      weatherState.bannerText = bannerText;
      weatherState.adviceShort = adviceShort;
      weatherState.adviceLong = adviceLong;
      weatherState.updatedAt = `${hh}:${mm} WIB`;
      weatherState.forecast = forecast;

      renderWeatherWidget();
      renderNotifications();
      if (currentNav === 'cuaca') renderSecondaryView('cuaca');
    } catch (err) {
      console.warn('Gagal memuat cuaca Open-Meteo:', err);
      if (weatherConditionEl && weatherTempEl?.textContent === '--°C') {
        weatherConditionEl.textContent = 'Gagal memuat cuaca';
      }
      if (weatherRainTextEl && weatherRainTextEl.textContent === 'Memuat data...') {
        weatherRainTextEl.textContent = 'Tidak terhubung';
      }
    }
  }

  /* =========================================================================
     14. Bootstrap Dashboard & Start Live Simulation
     ========================================================================= */
  async function bootstrapDashboard() {
    try {
      const { ok, data } = await apiRequest('/api/dashboard');
      if (ok && data.ok) {
        applyDashboardSnapshot(data);
        if (currentNav === 'admin' && activeUser.role !== 'admin') {
          navigateTo('dashboard', { pushHistory: false, replaceHistory: true });
        } else {
          updateDocumentTitle(currentNav);
        }
      }
    } catch (err) {
      if (err.message !== 'Unauthorized') {
        console.warn('Gagal memuat data awal dashboard:', err);
        renderPumpState();
        renderSoilSummaryCard();
        renderTankAndEnergyCards();
        renderPlotsTable();
        renderMoistureChart();
      }
    } finally {
      fetchLiveWeather();
      setInterval(fetchLiveWeather, 10 * 60 * 1000);
      startLiveSimulationLoop();
    }
  }

  const initialSection = getSectionFromLocation();
  if (initialSection !== 'dashboard') {
    navigateTo(initialSection, { pushHistory: false, replaceHistory: true });
  }

  bootstrapDashboard();
});
