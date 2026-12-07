import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

function renderBootFallback(container: HTMLElement | null, message: string) {
  if (!container) return;
  container.textContent = '';
  const wrap = document.createElement('div');
  wrap.style.cssText = 'min-height:100vh;background:#0a0a0a;color:#fafafa;display:flex;align-items:center;justify-content:center;padding:24px;font-family:sans-serif;';
  const card = document.createElement('div');
  card.style.cssText = 'max-width:480px;width:100%;background:#141414;border:1px solid rgba(255,255,255,0.12);border-radius:16px;padding:24px;';
  const title = document.createElement('h1');
  title.style.cssText = 'margin:0 0 12px;font-size:18px;font-weight:700;color:#D4AF37;';
  title.textContent = 'Não foi possível carregar a tela agora';
  const desc = document.createElement('p');
  desc.style.cssText = 'margin:0 0 16px;font-size:13px;color:#d4d4d8;word-break:break-word;';
  desc.textContent = message;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Recarregar';
  btn.style.cssText = 'background:#D4AF37;color:#000;border:none;border-radius:10px;padding:10px 18px;font-weight:700;font-size:13px;cursor:pointer;';
  btn.onclick = () => window.location.reload();
  card.appendChild(title);
  card.appendChild(desc);
  card.appendChild(btn);
  wrap.appendChild(card);
  container.appendChild(wrap);
}

const rootEl = document.getElementById('root');

if (typeof window !== 'undefined' && rootEl) {
  window.addEventListener('error', (event) => {
    if (rootEl.childElementCount === 0) {
      renderBootFallback(rootEl, event?.message || 'Erro de inicialização do aplicativo.');
    }
  });
}

try {
  if (rootEl) {
    createRoot(rootEl).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  }
} catch (err: any) {
  renderBootFallback(rootEl, err?.message || 'Falha ao iniciar o aplicativo.');
}
