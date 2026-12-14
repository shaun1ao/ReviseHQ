// ─────────────────────────────────────────────────────────────
//  ReviseHQ configuration
// ─────────────────────────────────────────────────────────────
export const config = {
  siteName: 'ReviseHQ',

  // The GitHub repo that holds the site + the PDFs.
  // Used for "Open upload page on GitHub" links, and as a fallback
  // to list files if papers.json hasn't been built yet.
  github: {
    owner: 'shaun1ao',      // your GitHub username, e.g. 'shantanu'
    repo: 'ReviseHQ',       // e.g. 'revisehq'
    branch: 'main',
  },

  // Top-level folder in the repo that holds every paper.
  papersDir: 'papers',

  // Where PDFs are served from. Leave '' when the site is hosted from the
  // same repo (GitHub Pages / Cloudflare Pages) — files load as relative paths.
  fileBaseUrl: '',

  // ── Admin login ────────────────────────────────────────────
  // Option A (default): a password. First visit to /#/admin lets you create
  // one and shows you a hash — paste it here so it works on every device.
  adminPasswordHash: '220fb8bbeb1592acd3f6c8b251b4b9fd4d47004c88d52160a33b5a0e8b79f31b',

  // Option B: Firebase Auth (email + password). Paste your Firebase web
  // config to switch the admin login to Firebase. Nothing else uses Firebase.
  firebase: null,
  adminEmails: [
    // 'you@example.com',
  ],
};
