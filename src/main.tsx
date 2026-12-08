import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';

const BOOT_RETRY_KEY = 'doiseme_boot_retry';
const RETRY_WINDOW_MS = 15_000;

let appMounted = false;

function renderBootFallback(container: HTMLElement | null, message: string) {
  if (!container) return;
  container.textContent = '';
  const wrap = document.createElement('div');
  wrap.style.cssText =
    'min-height:100vh;background:#0a0a0a;color:#fafafa;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,-apple-system,sans-serif;';
  const card = document.createElement('div');
  card.style.cssText =
    'max-width:480px;width:100%;background:#141414;border:1px solid rgba(255,255,255,0.12);border-radius:16px;padding:24px;';
  const title = document.createElement('h1');
  title.style.cssText = 'margin:0 0 12px;font-size:18px;font-weight:700;color:#D4AF37;';
  title.textContent = 'Não foi possível carregar a tela agora';
  const desc = document.createElement('p');
  desc.style.cssText = 'margin:0 0 16px;font-size:13px;color:#d4d4d8;word-break:break-word;line-height:1.5;';
  desc.textContent = message;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Recarregar';
  btn.style.cssText =
    'background:#D4AF37;color:#000;border:none;border-radius:10px;padding:10px 18px;font-weight:700;font-size:13px;cursor:pointer;';
  btn.onclick = () => {
    try {
      sessionStorage.removeItem(BOOT_RETRY_KEY);
    } catch {
      // ignore storage errors
    }
    window.location.reload();
  };
  card.appendChild(title);
  card.appendChild(desc);
  card.appendChild(btn);
  wrap.appendChild(card);
  container.appendChild(wrap);
}

function trySingleAutoReload(): boolean {
  try {
    const raw = sessionStorage.getItem(BOOT_RETRY_KEY);
    const lastTs = raw ? Number(raw) : 0;
    if (!lastTs || Date.now() - lastTs > RETRY_WINDOW_MS) {
      sessionStorage.setItem(BOOT_RETRY_KEY, String(Date.now()));
      window.location.reload();
      return true;
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

function isBootActiveFailure(container: HTMLElement | null): boolean {
  if (!container) return false;
  if (appMounted) return false;
  return container.childElementCount === 0 || Boolean(container.querySelector('#doiseme-boot-splash'));
}

const rootEl = document.getElementById('root');

if (typeof window !== 'undefined' && rootEl) {
  window.addEventListener('error', (event) => {
    if (isBootActiveFailure(rootEl)) {
      renderBootFallback(rootEl, event?.message || 'Erro de inicialização do aplicativo.');
    }
  });

  window.addEventListener('unhandledrejection', (event) => {
    if (isBootActiveFailure(rootEl)) {
      const reason = event?.reason;
      const msg =
        (typeof reason === 'string' && reason) ||
        reason?.message ||
        'Falha ao carregar módulos do aplicativo.';
      renderBootFallback(rootEl, msg);
    }
  });
}

async function bootstrapApp() {
  if (!rootEl) return;
  try {
    const [, {default: App}] = await Promise.all([
      import('./index.css'),
      import('./App.tsx'),
    ]);
    appMounted = true;
    try {
      sessionStorage.removeItem(BOOT_RETRY_KEY);
    } catch {
      // ignore storage errors
    }
    createRoot(rootEl).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  } catch (err: any) {
    const message = err?.message || 'Falha ao iniciar o aplicativo.';
    if (/Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(message)) {
      if (trySingleAutoReload()) {
        return;
      }
    }
    renderBootFallback(rootEl, message);
  }
}

void bootstrapApp();

