// ================================================================
// VESTORA - Service Worker
// Version: 2.0.0 (pré-cache corrigé : uniquement des fichiers existants)
// ================================================================

const CACHE_NAME = 'vestora-cache-v3';
const OFFLINE_URL = 'offline.html';

// ================================================================
// FICHIERS À PRÉ-CACHER (vérifiés : tous présents dans le dépôt)
// ================================================================
const urlsToCache = [
  // Pages principales
  'index.html',
  'investissement.html',
  'recharger-manuel.html',
  'login.html',
  'register.html',
  'reset-password.html',
  'recharger.html',
  'retrait.html',
  'activite.html',
  'profil.html',
  'parrainage.html',
  'boutique.html',
  'vendre.html',
  'avis.html',
  'about.html',
  'confiance.html',
  'investir.html',
  'services.html',
  'ebooks.html',
  'formations.html',
  'epargne.html',
  'forum.html',
  'discussion.html',
  'membres.html',
  'chat.html',
  'coming-soon.html',

  // Page hors ligne (obligatoire pour le fallback navigation)
  OFFLINE_URL,

  // Icônes locales (PWA)
  'icon.png',
  'icon-192.png',
  'icon-maskable.png',
  'apple-touch-icon.png',
  'favicon.png',
  'badge-icon.png',

  // Images opérateurs
  'images.png',
  'images1.png',
  'images2.png',
  'images3.png',
  'images4.png',
  'images5.png'
];

// ================================================================
// INSTALLATION
// ================================================================
self.addEventListener('install', (event) => {
  console.log('[Service Worker] Installation v2...');
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        // Cache individuel : une ressource manquante ne casse plus
        // l'installation entière (l'ancien addAll était bloquant).
        return Promise.allSettled(
          urlsToCache.map((url) =>
            cache.add(new Request(url, { cache: 'reload' }))
          )
        );
      })
      .then((results) => {
        const failed = results.filter((r) => r.status === 'rejected');
        if (failed.length) {
          console.warn('[Service Worker]', failed.length, 'ressources non mises en cache');
        }
        console.log('[Service Worker] Installation terminée');
        return self.skipWaiting();
      })
  );
});

// ================================================================
// ACTIVATION
// ================================================================
self.addEventListener('activate', (event) => {
  console.log('[Service Worker] Activation v2...');
  event.waitUntil(
    caches.keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((cacheName) => cacheName !== CACHE_NAME)
            .map((cacheName) => {
              console.log('[Service Worker] Suppression ancien cache:', cacheName);
              return caches.delete(cacheName);
            })
        )
      )
      .then(() => self.clients.claim())
  );
});

// ================================================================
// INTERCEPTION DES REQUÊTES
// ================================================================
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Ignorer le hors-GET (Auth, Firestore, etc. passent direct au réseau)
  if (request.method !== 'GET') return;

  // Ignorer Firebase / Google (données toujours à jour)
  if (
    url.hostname.includes('firebase') ||
    url.hostname.includes('googleapis') ||
    url.hostname.includes('gstatic') ||
    url.hostname.includes('google')
  ) {
    return;
  }

  // Ignorer la fonction serverless (toujours fraîche)
  if (url.pathname.startsWith('/api/')) return;

  // Ignorer analytics
  if (url.pathname.includes('analytics')) return;

  // ── Navigation : Network-First avec fallback hors ligne ──
  if (request.mode === 'navigate' || request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          return networkResponse;
        })
        .catch(() =>
          caches.match(request).then((cached) =>
            cached || caches.match(OFFLINE_URL)
          )
        )
    );
    return;
  }

  // ── Autres ressources : Cache-First avec mise à jour en arrière-plan ──
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        event.waitUntil(
          fetch(request)
            .then((networkResponse) => {
              if (networkResponse && networkResponse.ok) {
                return caches.open(CACHE_NAME).then((cache) =>
                  cache.put(request, networkResponse.clone())
                );
              }
            })
            .catch(() => {})
        );
        return cachedResponse;
      }

      return fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        })
        .catch(() =>
          new Response('Ressource non disponible hors ligne', {
            status: 503,
            statusText: 'Service Unavailable'
          })
        );
    })
  );
});

// ================================================================
// NOTIFICATIONS PUSH
// ================================================================
self.addEventListener('push', (event) => {
  let data = {
    title: 'VESTORA',
    body: 'Une nouvelle mise à jour est disponible',
    icon: 'icon-192.png',
    badge: 'badge-icon.png'
  };

  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: data.icon || 'icon-192.png',
    badge: data.badge || 'badge-icon.png',
    vibrate: [200, 100, 200],
    data: {
      url: data.url || '/index.html'
    },
    actions: [
      { action: 'open', title: 'Voir', icon: 'icon-192.png' },
      { action: 'close', title: 'Fermer' }
    ]
  };

  event.waitUntil(self.registration.showNotification(data.title || 'VESTORA', options));
});

// ================================================================
// CLIC SUR NOTIFICATION
// ================================================================
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'close') return;

  const url = event.notification.data?.url || '/index.html';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.includes(url) && 'focus' in client) {
            return client.focus();
          }
        }
        if (clients.openWindow) {
          return clients.openWindow(url);
        }
      })
  );
});

// ================================================================
// MESSAGES DU CLIENT (mise à jour immédiate du SW)
// ================================================================
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

console.log('[Service Worker] VESTORA Service Worker v2 chargé');
