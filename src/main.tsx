import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // مسیر نسبی: هم در dev (ریشه) و هم زیر /gamemo-pro-pwa/ در GitHub Pages درست کار می‌کند
    navigator.serviceWorker.register('sw.js').catch(() => {
      // در حالت توسعه یا بدون HTTPS ممکن است رجیستر نشود
    });
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
