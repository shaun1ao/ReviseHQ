# ReviseHQ

A modern, free past-paper library for your students. You browse by **exam board → subject → topic**, search everything, and see each question paper with its mark scheme beside it.

**Your GitHub repo is the database.** Every PDF sits in a folder that says what it is, and a new folder shows up as a new section on the site automatically.

```
papers/
└─ <board>/            aqa, edexcel, ocr, cie, wjec, ib … (or any new one)
   └─ <subject>/        physics, maths, chemistry …
      └─ <level>/       gcse, igcse, a-level, ib, other
         └─ <topic>/    energy, algebra … or full-papers
            ├─ 2023-june-paper-1-qp.pdf     ← question paper
            ├─ 2023-june-paper-1-ms.pdf     ← its mark scheme (paired automatically)
            └─ energy-set-1-tq.pdf          ← topic questions
```

File-name endings: `-qp` question paper · `-ms` mark scheme · `-tq` topic questions · `-notes` · `-other`.

You don't need to remember any of this: **Admin → Add papers** works out the path for you.

---

## Adding papers (day-to-day)

1. Open `yoursite/#/admin` and sign in.
2. Drop your PDFs in, or click **Add a paper without a file**. Fill in the board, subject, level, topic, type, year, series and paper. File names like `AQA GCSE Physics June 2023 Paper 1 MS.pdf` fill these in by themselves.
3. The page shows the **exact folder and file name**. Green segments are folders that already exist. Amber segments marked **new** don't exist yet. You don't create them by hand: GitHub creates them when you upload.
4. Click **Open this folder on GitHub**. Then drag in the files, which you can get already renamed with **Download renamed files**, and click **Commit changes**.
5. About a minute later the site has rebuilt and the papers are live.

**Faster: connect GitHub once** (Admin → *Connect GitHub*) and an **Upload to GitHub** button appears. The page then uploads the renamed files into the right folders for you.

## Editing papers after they're added (Admin → Manage)

- **Rename:** click a row's title and type a new display name.
- **Combine:** tick two or more files (e.g. a question paper and its mark scheme) → **Combine into one row**. Use **Separate** to split them again.
- **Change details:** **Edit details** lets you change the type, level, topic, year, series and paper number.
- **Hide:** removes a paper from the website but keeps the file on GitHub. Tick *Show hidden* to bring it back.
- **Delete:** permanently removes the file from GitHub.

Edits are staged first. Press **Save to GitHub** in the bar at the bottom to save them all in one go. They're stored in `overrides.json` in your repo, and students see them about a minute later.

Pairing is automatic when the question paper and mark scheme are in the same folder with the same name apart from `-qp` / `-ms`, or when they have the same year, series and paper. Use **Combine** for anything else.

---

## One-time setup (about 10 minutes, all free)

1. **Create a GitHub repo** (public), e.g. `revisehq`, and upload everything in this folder to it.
2. **Turn on Pages:** go to repo **Settings → Pages → Build and deployment → Source: GitHub Actions**. The included workflow (`.github/workflows/deploy.yml`) builds the paper index and publishes the site on every push. Your site will be at `https://<username>.github.io/revisehq/`.
3. **Edit `js/config.js`:**
   - `github.owner` / `github.repo`: these switch on the one-click "Open on GitHub" links.
   - `adminPasswordHash`: the first time you visit `#/admin` you create a password, and the page shows a hash. Paste it here and commit, so the password works on every device.
4. **Connect GitHub** (needed for Manage → Save, Delete and one-click uploads). In the admin page, go to **Connect GitHub** and follow the steps to make a *fine-grained token* with **Contents: Read and write** on this repo only. The token is saved only in that browser, so don't do this on a shared computer.
5. *(Optional)* **Firebase login instead of a password:** paste your Firebase web config into `config.firebase`, add your email to `adminEmails`, and enable Email/Password sign-in in Firebase Console → Authentication. With GitHub hosting the files, Firebase is only used for this login.

### Running it on your computer

```bash
node scripts/build-index.mjs        # rebuild papers.json after adding files locally
python3 -m http.server 5180         # then open http://localhost:5180
```

---

## Limits & alternatives (all free)

| Host | Free storage | Notes |
|---|---|---|
| **GitHub Pages** (default) | ~1 GB site, 100 MB per file | Roughly 1,000–2,000 typical papers. No card needed. |
| **Cloudflare Pages** | 20,000 files, 25 MB per file | Connect the same repo; unlimited bandwidth. Build command: `node scripts/build-index.mjs`, output dir `/`. Best upgrade when you outgrow GitHub Pages. |

Tips: compress big scanned PDFs before uploading (e.g. ilovepdf.com, or Preview → Export → Reduce File Size on a Mac). Only upload papers you have the right to share; most boards allow past papers to be shared for educational use, but check each board's terms.

## Files

| File | What it does |
|---|---|
| `index.html`, `styles.css` | The site shell and design |
| `js/app.js` | Pages: browse, search, viewer, admin |
| `js/paths.js` | Folder/file naming rules (build + parse paths) |
| `js/source.js` | Loads `papers.json` (or the GitHub API as a fallback) |
| `js/taxonomy.js` | Default boards, subjects, topics and filename auto-detection |
| `js/auth.js` | Admin login (password or Firebase) |
| `js/github.js` | Saves edits, uploads and deletes through the GitHub API |
| `overrides.json` | Your edits: display names, combined rows, hidden papers |
| `scripts/build-index.mjs` | Scans `papers/` and writes `papers.json` |

## Accounts, classes & quizzes (Firebase)

Everyone needs an account (email/password or Google) to use the site. People pick **Student** or **Teacher** when they sign up.

- **Teachers**: Classes → create a class → add courses (e.g. AQA · Physics · GCSE) → add students (join code, or by email) → set homework (a topic's papers, or a quiz) with a due date. Tick *Lock mark schemes until the due date* to hide those mark schemes from the class's students everywhere on the site until it's due.
- **Students**: Classes → enter the class code → see homework, mark it done or take the quiz (one hand-in).
- **Site owner**: the *Admin login* link at the bottom of every page (same password as before). The **Quizzes** tab builds multiple-choice quizzes (2–6 options, any number correct), or imports them from text:

```
question | number of options | option 1 | … | option N | correct answer(s)
What is the unit of energy? | 4 | Joule | Watt | Newton | Pascal | A
Which are renewable? | 4 | Wind | Coal | Solar | Gas | A; C
```

### One-time Firebase setup
1. Authentication → Sign-in method → enable **Email/Password** and **Google**.
2. Authentication → Settings → Authorised domains → add `shaun1ao.github.io`.
3. Firestore Database → Rules → paste the contents of `firestore.rules` → Publish.
4. Sign up on the site, open Admin → Quizzes, and copy the user ID it shows. In Firestore create collection `admins`, document ID = that user ID, any field (e.g. `name`). This lets that account save quizzes.

### Limits (no paid backend)
Mark-scheme locks and quiz answer keys are enforced in the browser. PDFs are public files, so a determined student with the direct link could still open a locked mark scheme, and quiz answers can be read by a technical user. Anyone can choose the Teacher role.
